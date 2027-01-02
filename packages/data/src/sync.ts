import { resolveLww, sameRecord, systemClock, type Clock } from '@sun/core';
import {
  ACCOUNT_DELETION_KEY,
  ALL_ENTITIES,
  OPTIONAL_ENTITIES,
  USER_ENTITIES,
  type Entity,
  type EntityMap,
  type OutboxItem,
  type SunDatabase,
  type UserEntity,
} from './db';
import { PushRejectedError, type PullPage, type RemoteStore } from './remote';
import { pruneCobroConflicts } from './cobroConflicts';

export interface SyncReport {
  pushed: number;
  pulled: number;
  /** Local versions that lost to a newer remote edit; kept in the trash. */
  lost: number;
  /** Rows the server refused in this round; they stay on the device and in the queue. */
  rejected: number;
}

/** A refused row is sent again after this long, in case the server's rule or its parent changed. */
export const REJECTED_RETRY_MS = 6 * 60 * 60 * 1000;

/** Queued changes that wait after a refusal; an edit queues the row again without the mark. */
export function waitingRejected(items: readonly OutboxItem[], now: string): Set<string> {
  const key = (item: OutboxItem) => `${item.entity}:${item.id}`;
  const due = Date.parse(now) - REJECTED_RETRY_MS;
  const waiting = new Set<string>();
  for (const item of items) {
    const at = item.rejectedAt ? Date.parse(item.rejectedAt) : Number.NaN;
    // A mark in the future comes from a clock that was corrected since: send the row again.
    if (at > due && at <= Date.parse(now)) waiting.add(key(item));
  }
  for (const item of items) if (!item.rejectedAt) waiting.delete(key(item));
  return waiting;
}

const PAGE = 500;
const cursorKey = (entity: Entity) => `cursor:${entity}`;
const locks = new Map<string, Promise<unknown>>();

function pendingRecord(db: SunDatabase, entity: Entity, id: string) {
  return db.outbox.where('[entity+id]').equals([entity, id]);
}

/**
 * Compare record contents, ignoring timestamps used only for versioning and nullable defaults. The
 * server stores hours with two decimals and fills the defaults of fields older records lack.
 */
function content(record: object) {
  return Object.fromEntries(
    Object.entries(record)
      .filter(
        ([key, value]) =>
          key !== 'updatedAt' &&
          key !== 'createdAt' &&
          value != null &&
          !(key === 'bonificacion' && value === 0) &&
          !(key === 'tipo' && value === 'regular'),
      )
      .map(([key, value]) => {
        if (key === 'deletedAt') return [key, true];
        if (key === 'hours') return [key, Math.round(Number(value) * 100) / 100];
        return [key, value];
      }),
  );
}

/** Two versions of a record that say the same: what changed is only when they were written. */
export function sameContent(a: object, b: object): boolean {
  return sameRecord(content(a), content(b));
}

/**
 * Sends the rows and, when the server refuses the data, halves the batch until only the rows to
 * blame are left out. Without this, one bad row would stop every later change and every download.
 */
async function pushAccepted<E extends UserEntity>(
  remote: RemoteStore,
  entity: E,
  rows: EntityMap[E][],
): Promise<{ canonical: EntityMap[E][] | null; rejected: string[] }> {
  try {
    return { canonical: (await remote.push(entity, rows)) ?? null, rejected: [] };
  } catch (error) {
    if (!(error instanceof PushRejectedError)) throw error;
    if (rows.length === 1) return { canonical: [], rejected: [rows[0]!.id] };
    const middle = Math.ceil(rows.length / 2);
    const first = await pushAccepted(remote, entity, rows.slice(0, middle));
    const second = await pushAccepted(remote, entity, rows.slice(middle));
    return {
      canonical:
        first.canonical && second.canonical ? [...first.canonical, ...second.canonical] : null,
      rejected: [...first.rejected, ...second.rejected],
    };
  }
}

/** Serializes sync and local account erasure, across tabs when Web Locks is available. */
export async function withSyncLock<T>(db: SunDatabase, work: () => Promise<T>): Promise<T> {
  const name = `sun-sync:${db.name}`;
  if (globalThis.navigator?.locks) return navigator.locks.request(name, work);
  const previous = locks.get(name);
  const next = (previous?.catch(() => undefined) ?? Promise.resolve()).then(work);
  locks.set(name, next);
  try {
    return await next;
  } finally {
    if (locks.get(name) === next) locks.delete(name);
  }
}

export interface SyncOptions {
  /** Optional entities whose server table exists (see OPTIONAL_ENTITIES). */
  enabled?: readonly Entity[];
}

export function syncOnce(
  db: SunDatabase,
  remote: RemoteStore,
  clock: Clock = systemClock,
  options: SyncOptions = {},
): Promise<SyncReport> {
  const skip = new Set(OPTIONAL_ENTITIES.filter((e) => !options.enabled?.includes(e)));
  return withSyncLock(db, () => runSync(db, remote, clock, skip));
}

async function runSync(
  db: SunDatabase,
  remote: RemoteStore,
  clock: Clock,
  skip: ReadonlySet<Entity>,
): Promise<SyncReport> {
  if (await db.meta.get(ACCOUNT_DELETION_KEY)) throw new Error('account_deleted');
  const report: SyncReport = { pushed: 0, pulled: 0, lost: 0, rejected: 0 };
  const pushesWithoutConfirmation = new Map<Entity, Set<string>>();

  async function archive<E extends Entity>(entity: E, local: EntityMap[E], row: EntityMap[E]) {
    if (sameContent(local, row)) return;
    // A payment already removed here lost nothing when the server settled its removal differently.
    if (entity === 'cobros' && local.deletedAt) return;
    await db.trash.add({ entity, record: local, lostAt: clock.now(), source: 'sync' });
    report.lost++;
  }

  /**
   * A guardia deleted on another device stays deleted: an edit made here without knowing (no
   * signal, app not opened since) is newer and would bring it back. The edit goes to the Papelera,
   * where the person can choose it. Bringing back one this device knew was deleted is queued with
   * `restores` and goes through: first the guardia as it was deleted, which is how the server tells
   * a restore from an edit made without knowing, and then this device's version in the usual push.
   */
  async function keepDeletions() {
    if (skip.has('guardias') || !remote.current) return;
    const queued = await db.outbox
      .where('[entity+id]')
      .between(['guardias', ''], ['guardias', '\uffff'])
      .toArray();
    const restored = new Set(queued.filter((item) => item.restores).map((item) => item.id));
    const waiting = waitingRejected(queued, clock.now());
    const ids = [...new Set(queued.map((item) => item.id))].filter(
      (id) => !waiting.has(`guardias:${id}`),
    );
    const live = new Map(
      (await db.guardias.bulkGet(ids)).flatMap((g) => (g && !g.deletedAt ? [[g.id, g]] : [])),
    );
    if (!live.size) return;
    const removed = (await remote.current('guardias', [...live.keys()])).filter((r) => r.deletedAt);
    const back = removed.filter(
      (row) => restored.has(row.id) && live.get(row.id)!.updatedAt > row.updatedAt,
    );
    if (back.length) {
      await pushAccepted(
        remote,
        'guardias',
        // After the deletion and before this device's version, which can be 1 ms later.
        back.map((row) => ({
          ...row,
          deletedAt: null,
          updatedAt: row.updatedAt.replace('Z', '999Z'),
        })),
      );
    }
    const deleted = removed.filter((row) => !restored.has(row.id));
    if (!deleted.length) return;
    await db.transaction('rw', [db.guardias, db.outbox, db.trash], async () => {
      for (const row of deleted) {
        const local = await db.guardias.get(row.id);
        // Changed while the server answered: what this device holds now decides.
        const pending = await pendingRecord(db, 'guardias', row.id).toArray();
        if (!local || local.deletedAt || pending.some((item) => item.restores)) continue;
        await archive('guardias', local, row);
        await db.guardias.put(row);
        await db.outbox.bulkDelete(pending.map((item) => item.seq!));
      }
    });
  }
  await keepDeletions();

  for (const entity of USER_ENTITIES) {
    if (skip.has(entity)) continue;
    const table = db.entityTable(entity);
    const { items, ids, rows } = await db.transaction('r', [table, db.outbox], async () => {
      const queued = await db.outbox
        .where('[entity+id]')
        .between([entity, ''], [entity, '\uffff'])
        .toArray();
      const waiting = waitingRejected(queued, clock.now());
      const items = queued.filter((item) => !waiting.has(`${item.entity}:${item.id}`));
      const ids = [...new Set(items.map((item) => item.id))];
      return { items, ids, rows: await table.bulkGet(ids) };
    });
    if (!items.length) continue;
    if (!rows.every((row) => row !== undefined))
      throw new Error(`push ${entity}: missing queued row`);
    const { canonical, rejected } = await pushAccepted(remote, entity, rows);
    const refused = new Set(rejected);
    if (canonical) {
      const confirmed = new Set(canonical.map((row) => row.id));
      const accepted = ids.filter((id) => !refused.has(id));
      if (
        canonical.length !== accepted.length ||
        confirmed.size !== accepted.length ||
        accepted.some((id) => !confirmed.has(id))
      ) {
        throw new Error(`push ${entity}: incomplete server confirmation`);
      }
    } else if (db.accountId) {
      throw new Error(`push ${entity}: missing server confirmation`);
    } else {
      pushesWithoutConfirmation.set(entity, new Set(ids.filter((id) => !refused.has(id))));
    }
    await db.transaction('rw', [table, db.outbox, db.trash], async () => {
      const rejectedAt = clock.now();
      await db.outbox.bulkDelete(
        items.filter((item) => !refused.has(item.id)).map((item) => item.seq!),
      );
      for (const item of items) {
        if (refused.has(item.id)) await db.outbox.update(item.seq!, { rejectedAt });
      }
      for (const row of canonical ?? []) {
        if (await pendingRecord(db, entity, row.id).count()) continue;
        const local = await table.get(row.id);
        if (local) await archive(entity, local, row);
        await table.put(row);
      }
    });
    report.pushed += rows.length - refused.size;
    report.rejected += refused.size;
  }

  for (const entity of ALL_ENTITIES) {
    if (skip.has(entity)) continue;
    // A transaction may commit after a later timestamp was already read.
    // Replay the complete ordered stream each round so it is eventually visible.
    let since: string | null = null;
    for (;;) {
      const page: PullPage<typeof entity> = await remote.pull(entity, since, PAGE);
      if (!page.rows.length) break;
      const cursor = page.cursor;
      if (!cursor || cursor === since) throw new Error(`pull ${entity}: cursor did not advance`);
      const table = db.entityTable(entity);
      await db.transaction('rw', [table, db.outbox, db.trash, db.meta], async () => {
        for (const row of page.rows) {
          // An edit queued during this round gets its own server acknowledgement next round.
          if (await pendingRecord(db, entity, row.id).count()) continue;
          const local = await table.get(row.id);
          if (local && (sameRecord(local, row) || resolveLww(local, row).winner === 'local'))
            continue;
          const unconfirmed = local ? pushesWithoutConfirmation.get(entity)?.delete(row.id) : false;
          // F3-4: the server removed a payment that is active here (another device marked the same
          // batch, or unmarked it). Keep this device's version, so the app can say so if another
          // payment took its place.
          const removedCobro = entity === 'cobros' && local && !local.deletedAt && row.deletedAt;
          if (local && (unconfirmed || removedCobro)) {
            await archive(entity, local, row);
          }
          await table.put(row);
          report.pulled++;
        }
        await db.meta.put({ key: cursorKey(entity), value: cursor });
      });
      since = cursor;
    }
  }
  // The screens apply the same rule at any moment; this only clears what no longer counts.
  if (!skip.has('cobros')) await pruneCobroConflicts(db);
  return report;
}
