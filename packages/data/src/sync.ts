import { resolveLww, systemClock, type Clock } from '@sun/core';
import { ALL_ENTITIES, USER_ENTITIES, type Entity, type EntityMap, type SunDatabase } from './db';
import type { RemoteStore } from './remote';

export interface SyncReport {
  pushed: number;
  pulled: number;
  /** Local versions that lost to a newer remote edit; kept in the trash. */
  lost: number;
}

const PAGE = 500;
const cursorKey = (e: Entity) => `cursor:${e}`;

/**
 * One sync round: push the outbox, then pull everything changed on the server since the last
 * cursor and merge by last write wins (R: updatedAt; tie → server).
 */
export async function syncOnce(
  db: SunDatabase,
  remote: RemoteStore,
  clock: Clock = systemClock,
): Promise<SyncReport> {
  const report: SyncReport = { pushed: 0, pulled: 0, lost: 0 };

  // 1. push, parents before children
  for (const entity of USER_ENTITIES) {
    const items = await db.outbox
      .where('[entity+id]')
      .between([entity, ''], [entity, '￿'])
      .toArray();
    if (!items.length) continue;
    const ids = [...new Set(items.map((i) => i.id))];
    const rows = (await db.entityTable(entity).bulkGet(ids)).filter(
      (r): r is EntityMap[typeof entity] => r !== undefined,
    );
    if (rows.length) await remote.push(entity, rows);
    await db.outbox.bulkDelete(items.map((i) => i.seq!));
    report.pushed += rows.length;
  }

  // 2. pull
  for (const entity of ALL_ENTITIES) {
    let since = (await db.meta.get(cursorKey(entity)))?.value ?? null;
    for (;;) {
      const page = await remote.pull(entity, since, PAGE);
      if (!page.rows.length) break;
      await db.transaction(
        'rw',
        [db.entityTable(entity), db.outbox, db.trash, db.meta],
        async () => {
          const table = db.entityTable(entity);
          for (const r of page.rows) {
            const local = await table.get(r.id);
            if (!local) {
              await table.put(r);
              continue;
            }
            const res = resolveLww(local, r);
            if (res.winner === 'local') continue; // still in the outbox, goes up next round
            await table.put(res.value);
            await db.outbox.where('[entity+id]').equals([entity, r.id]).delete();
            if (res.discarded) {
              await db.trash.add({ entity, record: res.discarded, lostAt: clock.now() });
              report.lost++;
            }
          }
          if (page.cursor) await db.meta.put({ key: cursorKey(entity), value: page.cursor });
        },
      );
      report.pulled += page.rows.length;
      since = page.cursor;
      if (page.rows.length < PAGE) break;
    }
  }
  return report;
}
