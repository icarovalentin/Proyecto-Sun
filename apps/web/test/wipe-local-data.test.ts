import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES, createRecord, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';

const dbs: SunDatabase[] = [];
const clock: Clock = { now: () => '2026-12-02T12:00:00.000Z' };

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('SunStore.wipeLocalData', () => {
  it('clears every local table and publishes an empty state', async () => {
    const db = new SunDatabase(`wipe-local-${crypto.randomUUID()}`);
    dbs.push(db);
    const store = new SunStore({
      db,
      clock,
      nowDate: () => new Date('2026-12-02T12:00:00Z'),
      nativeBridge: null,
    });
    await store.init();
    await store.saveProfile({ displayName: 'Dra. Ana' });
    const institution = await store.saveInstitution({
      name: 'IPS A',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 60_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 70_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const guardia = await store.saveGuardia(institution.id, {
      date: '2026-12-09',
      start: '07:00',
      end: '19:00',
    });
    await store.markBatchPaid(institution.id, '2026-12', {
      paidOn: '2026-12-10',
      amountReceived: 600_000,
    });
    await store.savePrefs({ onboardingDone: true });
    await db.holidays.put(
      createRecord(
        { countryCode: 'PY', date: '2026-12-25', name: 'Navidad', kind: 'decree' },
        clock,
      ),
    );
    await db.validatedCalendars.put({
      id: 'calendar-2026',
      userId: 'local',
      version: 'v1',
      year: 2026,
      country: 'PY',
      entries: [{ date: '2026-12-25', name: 'Navidad', kind: 'decree' }],
      isComplete: true,
      createdAt: clock.now(),
      updatedAt: clock.now(),
      deletedAt: null,
    });
    await db.trash.add({ entity: 'guardias', record: guardia, lostAt: clock.now() });
    await store.refresh();
    expect(store.getSnapshot().holidays).toHaveLength(1);
    expect(store.getSnapshot().validatedCalendar?.id).toBe('calendar-2026');
    expect(store.getSnapshot().pendingChanges).toBeGreaterThan(0);

    await store.wipeLocalData();

    for (const table of [
      db.profiles,
      db.institutions,
      db.guardias,
      db.cobros,
      db.holidays,
      db.validatedCalendars,
      db.outbox,
      db.trash,
      db.meta,
    ]) {
      expect(await table.count(), `${table.name} should be empty`).toBe(0);
    }
    expect(store.getSnapshot()).toMatchObject({
      ready: true,
      profile: null,
      institutions: [],
      guardias: [],
      deletedGuardias: [],
      cobros: [],
      holidays: [],
      validatedCalendar: null,
      pendingChanges: 0,
      conflicts: [],
    });
    expect(store.getSnapshot().prefs.onboardingDone).toBe(false);
  });
});
