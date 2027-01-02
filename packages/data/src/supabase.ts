import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Entity, EntityMap, UserEntity } from './db';
import { PushRejectedError, type PullPage, type RemoteStore } from './remote';

export type { SupabaseClient } from '@supabase/supabase-js';

/** Creates a browser Supabase client with persisted offline-friendly auth session. */
export function createSupabaseClient(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

/** Columns whose names differ beyond camelCase → snake_case. */
const RENAMES: Record<string, string> = { start: 'start_time', end: 'end_time' };
const UNRENAMES = Object.fromEntries(Object.entries(RENAMES).map(([k, v]) => [v, k]));
const TIMESTAMPS = new Set(['createdAt', 'updatedAt', 'deletedAt']);
const SERVER_ONLY = new Set(['server_updated_at', 'user_id']);

/** Entities whose Supabase table name differs from the local store key. */
const TABLES: Partial<Record<Entity, string>> = { validatedCalendars: 'validated_calendars' };
const tableFor = (entity: Entity) => TABLES[entity] ?? entity;

const snake = (k: string) => RENAMES[k] ?? k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camel = (k: string) =>
  UNRENAMES[k] ?? k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

export function toRow(record: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [snake(k), v]));
}

/** Server row → local record: camelCase keys, ISO timestamps like the device writes them. */
export function fromRow<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (SERVER_ONLY.has(k)) continue;
    const key = camel(k);
    out[key] = TIMESTAMPS.has(key) && typeof v === 'string' ? new Date(v).toISOString() : v;
    if (key === 'hours' && typeof v === 'string') out[key] = Number(v);
  }
  return out as T;
}

/** Local record → server row with the per-entity column names. */
export function toRowFor(entity: Entity, record: object): Record<string, unknown> {
  const row = toRow(record);
  if (entity === 'validatedCalendars' && 'country' in row) {
    row.country_code = row.country;
    delete row.country;
  }
  // PostgREST fills a column that only some rows of a batch carry with NULL, not with its default,
  // so an older guardia without these fields would make the server refuse the whole batch.
  if (entity === 'guardias') {
    row.bonificacion ??= 0;
    row.tipo ??= 'regular';
  }
  return row;
}

/** Codes that blame the row: bad value (22), broken constraint (23), other owner, row limit. */
const REJECTED_ROW = /^(?:22|23)[0-9A-Z]{3}$|^42501$|^54000$|^PGRST204$/;

/**
 * Turns a refused write into an error that says whether the data is to blame. A profile refused for
 * its owner means the account itself is gone or changed, which is not something to set aside.
 */
function pushError(entity: Entity, error: { code?: string; message: string } | null): Error {
  const code = error?.code ?? '';
  const accountProblem = entity === 'profiles' && (code === '42501' || code === '23503');
  if (REJECTED_ROW.test(code) && !accountProblem) return new PushRejectedError(entity, code);
  return new Error(`push ${entity}: ${error?.message ?? 'no answer from the server'}`);
}

/** Server row → local record, keeping fields that only some entities store. */
export function fromRowFor<E extends Entity>(
  entity: E,
  row: Record<string, unknown>,
): EntityMap[E] {
  const out = fromRow<EntityMap[E]>(row) as unknown as Record<string, unknown>;
  if (entity === 'validatedCalendars') {
    if (row.user_id !== undefined) out.userId = row.user_id;
    if (row.country_code !== undefined) {
      out.country = row.country_code;
      delete out.countryCode;
    }
  }
  return out as unknown as EntityMap[E];
}

/** Pin a request to the intended account even if Auth switches before fetch runs. */
export async function accountAuthorization(client: SupabaseClient, accountId?: string) {
  const { data, error } = await client.auth.getSession();
  const session = data.session;
  if (error || !session || (accountId !== undefined && session.user.id !== accountId)) {
    throw new Error('account_session_changed');
  }
  return { accountId: session.user.id, header: `Bearer ${session.access_token}` };
}

const SYNC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function syncTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' && SYNC_TIMESTAMP.test(value) && Number.isFinite(Date.parse(value))
  );
}

function readCursor(value: string | null): { timestamp: string; id?: string } | null {
  if (!value) return null;
  if (syncTimestamp(value)) return { timestamp: value };
  try {
    const cursor: unknown = JSON.parse(value);
    if (
      Array.isArray(cursor) &&
      cursor.length === 2 &&
      syncTimestamp(cursor[0]) &&
      typeof cursor[1] === 'string' &&
      UUID.test(cursor[1])
    ) {
      return { timestamp: cursor[0], id: cursor[1] };
    }
  } catch {
    // An unrecognized cursor must not suppress rows.
  }
  return null;
}

function cursorMicros(timestamp: string): bigint {
  const fraction = timestamp.match(/\.(\d{1,6})/)?.[1] ?? '';
  return (
    BigInt(Date.parse(timestamp.replace(/\.\d{1,6}/, ''))) * 1000n + BigInt(fraction.padEnd(6, '0'))
  );
}

const ownerColumn = (entity: Entity) => (entity === 'profiles' ? 'id' : 'user_id');
const PUSH_BATCH = 100;

/** Pending removals first, so they free the batch before a new payment is checked. */
const removalsFirst = <T extends { deletedAt: string | null }>(rows: T[]) =>
  [...rows].sort((a, b) => Number(!!b.deletedAt) - Number(!!a.deletedAt));

/** Supabase sync bound to an account. RLS remains the database authorization boundary. */
export class SupabaseRemote implements RemoteStore {
  constructor(
    private readonly client: SupabaseClient,
    private readonly accountId: string,
  ) {}

  async push<E extends UserEntity>(entity: E, rows: EntityMap[E][]): Promise<EntityMap[E][]> {
    if (entity === 'pagos') return this.pushRows(entity, removalsFirst(rows));
    if (entity !== 'cobros') return this.pushRows(entity, rows);

    const canonical: EntityMap[E][] = [];
    for (const row of removalsFirst(rows)) {
      const { header } = await accountAuthorization(this.client, this.accountId);
      const { data, error } = await this.client
        .rpc('sync_cobro', {
          change: { ...toRow(row), user_id: this.accountId },
        })
        .setHeader('Authorization', header);
      // Keep the table write during the rollout while PostgREST cannot resolve the RPC.
      if (error?.code === 'PGRST202') {
        canonical.push(...(await this.pushRows(entity, [row])));
      } else {
        if (error || !data) throw pushError(entity, error);
        canonical.push(fromRow<EntityMap[E]>(data as Record<string, unknown>));
      }
    }
    return canonical;
  }

  private async pushRows<E extends UserEntity>(
    entity: E,
    rows: EntityMap[E][],
  ): Promise<EntityMap[E][]> {
    const canonical: EntityMap[E][] = [];
    for (let i = 0; i < rows.length; i += PUSH_BATCH) {
      const batch = rows.slice(i, i + PUSH_BATCH);
      const payload = batch.map((row) =>
        entity === 'profiles' ? toRow(row) : { ...toRowFor(entity, row), user_id: this.accountId },
      );
      const { header } = await accountAuthorization(this.client, this.accountId);
      const result = await this.client
        .from(tableFor(entity))
        .upsert(payload, { onConflict: 'id' })
        .select('*')
        .setHeader('Authorization', header);
      if (result.error) throw pushError(entity, result.error);
      const confirmed = (result.data ?? []) as Record<string, unknown>[];
      const confirmedIds = new Set(confirmed.map((row) => row.id));
      const skipped = batch.filter((row) => !confirmedIds.has(row.id)).map((row) => row.id);
      if (skipped.length) {
        // Skipped LWW updates do not appear in RETURNING.
        const authorization = await accountAuthorization(this.client, this.accountId);
        const current = await this.client
          .from(tableFor(entity))
          .select('*')
          .eq(ownerColumn(entity), this.accountId)
          .in('id', skipped)
          .setHeader('Authorization', authorization.header);
        if (current.error) throw new Error(`push ${entity}: ${current.error.message}`);
        confirmed.push(...((current.data ?? []) as Record<string, unknown>[]));
      }
      canonical.push(...confirmed.map((row) => fromRowFor(entity, row)));
    }
    return canonical;
  }

  async current<E extends UserEntity>(entity: E, ids: readonly string[]): Promise<EntityMap[E][]> {
    const found: EntityMap[E][] = [];
    for (let i = 0; i < ids.length; i += PUSH_BATCH) {
      const { header } = await accountAuthorization(this.client, this.accountId);
      const { data, error } = await this.client
        .from(tableFor(entity))
        .select('*')
        .eq(ownerColumn(entity), this.accountId)
        .in('id', ids.slice(i, i + PUSH_BATCH))
        .setHeader('Authorization', header);
      if (error) throw new Error(`push ${entity}: ${error.message}`);
      const rows = (data ?? []) as Record<string, unknown>[];
      found.push(...rows.map((row) => fromRowFor(entity, row)));
    }
    return found;
  }

  async pull<E extends Entity>(
    entity: E,
    since: string | null,
    limit: number,
  ): Promise<PullPage<E>> {
    const { header } = await accountAuthorization(this.client, this.accountId);
    let q = this.client
      .from(tableFor(entity))
      .select('*')
      .order('server_updated_at')
      .order('id')
      .limit(limit)
      .setHeader('Authorization', header);
    if (entity !== 'holidays') q = q.eq(ownerColumn(entity), this.accountId);
    const cursor = readCursor(since);
    if (cursor?.id) {
      q = q.or(
        `server_updated_at.gt.${cursor.timestamp},and(server_updated_at.eq.${cursor.timestamp},id.gt.${cursor.id})`,
      );
    } else if (cursor) {
      // Version 1 stored a timestamp only, so replay the boundary once.
      q = q.gte('server_updated_at', cursor.timestamp);
    }
    const { data, error } = await q;
    if (error) throw new Error(`pull ${entity}: ${error.message}`);
    const rows = (data ?? []) as Record<string, unknown>[];
    let timestamp = cursor ? cursorMicros(cursor.timestamp) : null;
    let id = cursor?.id?.toLowerCase() ?? '';
    for (const row of rows) {
      if (
        !syncTimestamp(row.server_updated_at) ||
        typeof row.id !== 'string' ||
        !UUID.test(row.id)
      ) {
        throw new Error(`pull ${entity}: invalid server cursor`);
      }
      const nextTime = cursorMicros(row.server_updated_at);
      const nextId = row.id.toLowerCase();
      if (
        timestamp !== null &&
        (nextTime < timestamp || (nextTime === timestamp && nextId <= id))
      ) {
        throw new Error(`pull ${entity}: cursor did not advance`);
      }
      timestamp = nextTime;
      id = nextId;
    }
    const last = rows[rows.length - 1];
    return {
      rows: rows.map((r) => fromRowFor(entity, r)),
      cursor: last ? JSON.stringify([last.server_updated_at, last.id]) : since,
    };
  }
}
