import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES, type Clock, type Guardia } from '@sun/core';
import {
  SunDatabase,
  type Entity,
  type EntityMap,
  type RemoteStore,
  type UserEntity,
} from '@sun/data';
import { SunStore } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

class InMemoryRemote implements RemoteStore {
  readonly pushed: Record<string, unknown[]> = {};
  readonly pulled: Partial<Record<Entity, unknown[]>> = {};

  async push<E extends UserEntity>(entity: E, rows: EntityMap[E][]): Promise<void> {
    this.pushed[entity] = [...(this.pushed[entity] ?? []), ...rows];
  }

  async pull<E extends Entity>(
    entity: E,
    since: string | null,
  ): Promise<{ rows: EntityMap[E][]; cursor: string | null }> {
    const rows = (since ? [] : (this.pulled[entity] ?? [])) as EntityMap[E][];
    return {
      rows,
      cursor: rows.length > 0 ? '2026-12-03T12:00:00Z' : since,
    };
  }
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('SunStore syncWithRemote & LWW conflict resolution (F3-3 / F3-4)', () => {
  it('pushes outbox changes via syncWithRemote and clears pendingChanges', async () => {
    const db = new SunDatabase(`sun-sync-push-${++seq}`);
    dbs.push(db);
    const store = new SunStore({
      db,
      clock: fakeClock('2026-12-03T10:00:00Z'),
      nowDate: () => new Date('2026-12-03T10:00:00Z'),
    });
    await store.refresh();

    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-12-01', start: '07:00', end: '19:00' });
    expect(store.getSnapshot().pendingChanges).toBe(2);

    const remote = new InMemoryRemote();
    const report = await store.syncWithRemote(remote);
    expect(report.pushed).toBe(2);
    expect(store.getSnapshot().pendingChanges).toBe(0);
    expect(remote.pushed.institutions).toHaveLength(1);
    expect(remote.pushed.guardias).toHaveLength(1);
  });

  it('stores LWW lost version in conflicts and restores it when chosen', async () => {
    const db = new SunDatabase(`sun-sync-conflict-${++seq}`);
    dbs.push(db);
    let now = '2026-12-03T10:00:00Z';
    const store = new SunStore({
      db,
      clock: { now: () => now },
      nowDate: () => new Date(now),
    });
    await store.refresh();

    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const localG = await store.saveGuardia(inst.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      amount: 900_000,
    });

    const remote = new InMemoryRemote();
    const newerRemoteG: Guardia = {
      ...localG,
      amount: 1_050_000,
      amountIsManual: true,
      updatedAt: '2026-12-03T11:00:00Z',
    };
    remote.pulled.guardias = [newerRemoteG];

    const report = await store.syncWithRemote(remote);
    expect(report.lost).toBe(1);
    const snapAfterSync = store.getSnapshot();
    expect(snapAfterSync.guardias[0]?.amount).toBe(1_050_000);
    expect(snapAfterSync.conflicts).toHaveLength(1);

    now = '2026-12-03T12:00:00Z';
    const conflictSeq = snapAfterSync.conflicts[0]!.seq!;
    await store.resolveConflict(conflictSeq, true);

    const snapResolved = store.getSnapshot();
    expect(snapResolved.conflicts).toHaveLength(0);
    expect(snapResolved.guardias[0]?.amount).toBe(900_000);
    expect(snapResolved.pendingChanges).toBeGreaterThan(0);
  });
});
