import { resolveLww, sameRecord, systemClock, type Clock } from '@sun/core';
import {
  ACCOUNT_DELETION_KEY,
  ALL_ENTITIES,
  OPTIONAL_ENTITIES,
  USER_ENTITIES,
  type Entity,
  type EntityMap,
  type SunDatabase,
} from './db';
import type { PullPage, RemoteStore } from './remote';

export interface SyncReport {
  pushed: number;
  pulled: number;
  /** Local versions that lost to a newer remote edit; kept in the trash. */
  lost: number;
}

const PAGE = 500;
const cursorKey = (entity: Entity) => `cursor:${entity}`;
const locks = new Map<string, Promise<unknown>>();

function pendingRecord(db: SunDatabase, entity: Entity, id: string) {
  return db.outbox.where('[entity+id]').equals([entity, id]);
}

/** Compare record contents, ignoring timestamps used only for versioning and nullable defaults. */
function content(record: object) {
  return Object.fromEntries(
    Object.entries(record).filter(
      ([key, value]) => key !== 'updatedAt' && key !== 'createdAt' && value != null,
    ),
  );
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
  const report: SyncReport = { pushed: 0, pulled: 0, lost: 0 };
  const pushesWithoutConfirmation = new Map<Entity, Set<string>>();

  /** F3-4: payments set aside in this run, checked once the whole pull is in. */
  const setAsideCobros: number[] = [];
  /** F3-4: payments that were removed here and came back active (the other device chose them). */
  const revivedCobros = new Set<string>();

  async function archive<E extends Entity>(entity: E, local: EntityMap[E], row: EntityMap[E]) {
    if (sameRecord(content(local), content(row))) return;
    // A payment already removed here lost nothing when the server settled its removal differently.
    if (entity === 'cobros' && local.deletedAt) return;
    const seq = await db.trash.add({ entity, record: local, lostAt: clock.now(), source: 'sync' });
    if (entity === 'cobros') setAsideCobros.push(seq);
    report.lost++;
  }

  for (const entity of USER_ENTITIES) {
    if (skip.has(entity)) continue;
    const table = db.entityTable(entity);
    const { items, ids, rows } = await db.transaction('r', [table, db.outbox], async () => {
      const items = await db.outbox
        .where('[entity+id]')
        .between([entity, ''], [entity, '\uffff'])
        .toArray();
      const ids = [...new Set(items.map((item) => item.id))];
      return { items, ids, rows: await table.bulkGet(ids) };
    });
    if (!items.length) continue;
    if (!rows.every((row) => row !== undefined))
      throw new Error(`push ${entity}: missing queued row`);
    const canonical = await remote.push(entity, rows);
    if (canonical) {
      const confirmed = new Set(canonical.map((row) => row.id));
      if (
        canonical.length !== ids.length ||
        confirmed.size !== ids.length ||
        ids.some((id) => !confirmed.has(id))
      ) {
        throw new Error(`push ${entity}: incomplete server confirmation`);
      }
    } else if (db.accountId) {
      throw new Error(`push ${entity}: missing server confirmation`);
    } else {
      pushesWithoutConfirmation.set(entity, new Set(ids));
    }
    await db.transaction('rw', [table, db.outbox, db.trash], async () => {
      await db.outbox.bulkDelete(items.map((item) => item.seq!));
      for (const row of canonical ?? []) {
        if (await pendingRecord(db, entity, row.id).count()) continue;
        const local = await table.get(row.id);
        if (local) await archive(entity, local, row);
        await table.put(row);
      }
    });
    report.pushed += rows.length;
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
          if (entity === 'cobros' && local?.deletedAt && !row.deletedAt) revivedCobros.add(row.id);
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
  if (!skip.has('cobros')) {
    await keepOnlyReplacedCobros(db, setAsideCobros, revivedCobros);
    await dropUnmarkedCobros(db);
  }
  return report;
}

/**
 * F3-4: a payment set aside in this run stays in the trash only when another payment of the same
 * batch replaced it: the server removes the older payment at the exact moment of the newer one. A
 * removal at another moment is an unmark (then maybe a new mark) made on purpose on another device,
 * and a winner that was removed here and came back is the other device choosing it in the
 * Papelera: the person already decided, so neither warns again.
 */
async function keepOnlyReplacedCobros(
  db: SunDatabase,
  seqs: readonly number[],
  revived: ReadonlySet<string>,
): Promise<void> {
  if (!seqs.length) return;
  await db.transaction('rw', [db.trash, db.cobros], async () => {
    for (const seq of seqs) {
      const item = await db.trash.get(seq);
      if (!item) continue;
      const lost = item.record as EntityMap['cobros'];
      const now = await db.cobros.get(lost.id);
      const removedAt = now?.deletedAt ?? null;
      const winner = removedAt
        ? await db.cobros
            .filter(
              (c) =>
                !c.deletedAt &&
                c.id !== lost.id &&
                c.institutionId === lost.institutionId &&
                c.period === lost.period,
            )
            .first()
        : undefined;
      const replaced =
        winner !== undefined &&
        Date.parse(winner.updatedAt) === Date.parse(removedAt!) &&
        !revived.has(winner.id);
      if (!replaced) await db.trash.delete(seq);
      else await db.trash.update(seq, { keptId: winner.id });
    }
  });
}

/**
 * F3-4: a payment set aside only matters while the payment that took its place is still the
 * batch's active one. Once that one is unmarked (and maybe another marked), the card goes, so an
 * old payment never shows up against a later mark.
 */
export async function dropUnmarkedCobros(db: SunDatabase): Promise<void> {
  await db.transaction('rw', [db.trash, db.cobros], async () => {
    const items = await db.trash.where('entity').equals('cobros').toArray();
    for (const item of items) {
      if (item.seq === undefined) continue;
      const lost = item.record as EntityMap['cobros'];
      let current: boolean;
      if (item.keptId) {
        const kept = await db.cobros.get(item.keptId);
        current = Boolean(kept && !kept.deletedAt);
      } else {
        current =
          (await db.cobros
            .filter(
              (c) =>
                !c.deletedAt &&
                c.id !== lost.id &&
                c.institutionId === lost.institutionId &&
                c.period === lost.period,
            )
            .count()) > 0;
      }
      if (!current) await db.trash.delete(item.seq);
    }
  });
}
