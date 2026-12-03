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
import {
  EMPTY_REPORT_INFO,
  SunStore,
  type SyncedInstitution,
  type SyncedProfile,
} from '../src/data/store';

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

  it('pushes profile report fields and institution reportInfo via syncWithRemote', async () => {
    const db = new SunDatabase(`sun-sync-prefs-push-${++seq}`);
    dbs.push(db);
    const store = new SunStore({
      db,
      clock: fakeClock('2026-12-03T10:00:00Z'),
      nowDate: () => new Date('2026-12-03T10:00:00Z'),
    });
    await store.refresh();

    await store.saveProfile({ displayName: 'Dra. Laura Giménez' });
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

    await store.savePrefs({
      profession: 'Médica cirujana',
      city: 'Asunción',
      regProf: '12345',
      ci: '4.567.890',
      phone: '+595 981 000000',
      email: 'laura@example.com',
      institutionInfo: {
        [inst.id]: {
          ...EMPTY_REPORT_INFO,
          legalName: 'Instituto de Previsión Social',
          ruc: '80000001-1',
        },
      },
    });

    const remote = new InMemoryRemote();
    await store.syncWithRemote(remote);

    const pushedProfile = remote.pushed.profiles?.at(-1) as SyncedProfile | undefined;
    expect(pushedProfile?.regProf).toBe('12345');
    expect(pushedProfile?.ci).toBe('4.567.890');
    expect(pushedProfile?.profession).toBe('Médica cirujana');
    expect(pushedProfile?.city).toBe('Asunción');
    expect(pushedProfile?.phone).toBe('+595 981 000000');
    expect(pushedProfile?.email).toBe('laura@example.com');

    const pushedInst = remote.pushed.institutions?.at(-1) as SyncedInstitution | undefined;
    expect(pushedInst?.reportInfo?.legalName).toBe('Instituto de Previsión Social');
    expect(pushedInst?.reportInfo?.ruc).toBe('80000001-1');
  });

  it('hydrates prefs from pulled remote profile and institution reportInfo', async () => {
    const db = new SunDatabase(`sun-sync-prefs-pull-${++seq}`);
    dbs.push(db);
    const store = new SunStore({
      db,
      clock: fakeClock('2026-12-03T10:00:00Z'),
      nowDate: () => new Date('2026-12-03T10:00:00Z'),
    });
    await store.refresh();

    const remote = new InMemoryRemote();
    const remoteProfile: SyncedProfile = {
      id: 'user-1',
      createdAt: '2026-12-03T09:00:00Z',
      updatedAt: '2026-12-03T11:00:00Z',
      deletedAt: null,
      displayName: 'Dr. Mateo Vera',
      countryCode: 'PY',
      locale: 'es-PY',
      profession: 'Pediatra',
      city: 'Luque',
      regProf: '99887',
      ci: '1.234.567',
      phone: '+595 971 111222',
      email: 'mateo@example.com',
    };
    const remoteInst: SyncedInstitution = {
      id: 'inst-1',
      createdAt: '2026-12-03T09:00:00Z',
      updatedAt: '2026-12-03T11:00:00Z',
      deletedAt: null,
      name: 'Sanatorio Migone',
      color: '#5B6CFF',
      rates: {
        diurna: { semana: 80_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
      reportInfo: {
        ...EMPTY_REPORT_INFO,
        legalName: 'Sanatorio Migone S.A.',
        contactName: 'RRHH',
      },
    };
    remote.pulled.profiles = [remoteProfile];
    remote.pulled.institutions = [remoteInst];

    await store.syncWithRemote(remote);

    const { prefs } = store.getSnapshot();
    expect(prefs.profession).toBe('Pediatra');
    expect(prefs.city).toBe('Luque');
    expect(prefs.regProf).toBe('99887');
    expect(prefs.ci).toBe('1.234.567');
    expect(prefs.phone).toBe('+595 971 111222');
    expect(prefs.email).toBe('mateo@example.com');
    expect(prefs.institutionInfo['inst-1']?.legalName).toBe('Sanatorio Migone S.A.');
    expect(prefs.institutionInfo['inst-1']?.contactName).toBe('RRHH');
  });

  it('syncs multi-date batch guardias with bonificación and propagates disabling to 0', async () => {
    const db = new SunDatabase(`sun-sync-bonus-${++seq}`);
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
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const created = await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: ['2026-12-01', '2026-12-08'],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      bonificacion: 100_000,
    });

    const remote = new InMemoryRemote();
    await store.syncWithRemote(remote);
    const pushed = remote.pushed.guardias as Guardia[];
    expect(pushed).toHaveLength(2);
    expect(pushed.map((g) => g.bonificacion)).toEqual([100_000, 100_000]);

    now = '2026-12-03T11:00:00Z';
    await store.saveGuardia(
      inst.id,
      {
        date: created[0]!.date,
        start: created[0]!.start,
        end: created[0]!.end,
        bonificacion: 0,
        resetAmount: true,
      },
      created[0]!.id,
    );
    await store.syncWithRemote(remote);
    const latestPushed = (remote.pushed.guardias as Guardia[]).at(-1)!;
    expect(latestPushed.bonificacion).toBe(0);
    expect(latestPushed.amount).toBe(600_000);
  });
});
