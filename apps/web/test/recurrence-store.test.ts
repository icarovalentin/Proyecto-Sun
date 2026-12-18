import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { RecurringSeriesConflictError } from '../src/guardias/recurrenceModel';
import { SunStore } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

function createStore() {
  const db = new SunDatabase(`sun-recurring-store-${++seq}`);
  dbs.push(db);
  const store = new SunStore({
    db,
    clock: { now: () => '2026-01-01T12:00:00.000Z' },
    nowDate: () => new Date('2026-01-01T12:00:00.000Z'),
  });
  return { db, store };
}

async function createInstitution(store: SunStore) {
  await store.init();
  return store.saveInstitution({
    name: 'Hospital Ficticio',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 100, finde: 120, feriado: 150 },
      nocturna: { semana: 110, finde: 130, feriado: 160 },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('SunStore.saveRecurringGuardias', () => {
  it('creates one atomic 12h guardia per weekly occurrence', async () => {
    const { store } = createStore();
    const institution = await createInstitution(store);

    const saved = await store.saveRecurringGuardias({
      institutionId: institution.id,
      recurrence: {
        startDate: '2026-01-05',
        frequency: 'weekly',
        weekdays: [1],
        end: { kind: 'count', value: 3 },
      },
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    expect(saved.map((g) => g.date)).toEqual(['2026-01-05', '2026-01-12', '2026-01-19']);
    expect(store.getSnapshot().guardias).toHaveLength(3);
  });

  it('creates two guardias per monthly 24h occurrence across midnight', async () => {
    const { store } = createStore();
    const institution = await createInstitution(store);

    const saved = await store.saveRecurringGuardias({
      institutionId: institution.id,
      recurrence: {
        startDate: '2026-01-30',
        frequency: 'monthly',
        end: { kind: 'count', value: 2 },
      },
      blockMode: '24h',
      start: '19:00',
      end: '07:00',
      startWith24: 'nocturna',
    });

    expect(saved.map((g) => `${g.date} ${g.start}`)).toEqual([
      '2026-01-30 19:00',
      '2026-01-31 07:00',
      '2026-03-30 19:00',
      '2026-03-31 07:00',
    ]);
  });

  it('rejects conflicts and leaves the series uncommitted', async () => {
    const { db, store } = createStore();
    const institution = await createInstitution(store);
    await store.saveGuardia(institution.id, {
      date: '2026-01-05',
      start: '07:00',
      end: '19:00',
    });

    await expect(
      store.saveRecurringGuardias({
        institutionId: institution.id,
        recurrence: {
          startDate: '2026-01-05',
          frequency: 'weekly',
          weekdays: [1],
          end: { kind: 'count', value: 2 },
        },
        blockMode: 'diurna',
        start: '07:00',
        end: '19:00',
      }),
    ).rejects.toBeInstanceOf(RecurringSeriesConflictError);

    expect(await db.guardias.count()).toBe(1);
    expect(store.getSnapshot().guardias).toHaveLength(1);
  });
});
