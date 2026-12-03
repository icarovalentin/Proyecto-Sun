import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Entity, EntityMap, UserEntity } from './db';
import type { PullPage, RemoteStore } from './remote';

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

/** RemoteStore backed by Supabase (PostgREST). RLS scopes every query to the signed-in user. */
export class SupabaseRemote implements RemoteStore {
  constructor(private readonly client: SupabaseClient) {}

  async push<E extends UserEntity>(entity: E, rows: EntityMap[E][]): Promise<void> {
    const { error } = await this.client.from(entity).upsert(rows.map(toRow), { onConflict: 'id' });
    if (error) throw new Error(`push ${entity}: ${error.message}`);
  }

  async pull<E extends Entity>(
    entity: E,
    since: string | null,
    limit: number,
  ): Promise<PullPage<E>> {
    let q = this.client.from(entity).select('*').order('server_updated_at').limit(limit);
    if (since) q = q.gt('server_updated_at', since);
    const { data, error } = await q;
    if (error) throw new Error(`pull ${entity}: ${error.message}`);
    const rows = (data ?? []) as Record<string, unknown>[];
    const last = rows.at(-1);
    return {
      rows: rows.map((r) => fromRow<EntityMap[E]>(r)),
      cursor: last ? String(last.server_updated_at) : since,
    };
  }
}
