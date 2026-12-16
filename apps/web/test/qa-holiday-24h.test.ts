import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  createRecord,
  DEFAULT_TIMES,
  systemClock,
  type CountryCode,
  type HolidayEntry,
  type ValidatedCalendar,
} from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';

function createHolidayRow(
  overrides: Partial<{
    countryCode: CountryCode;
    date: string;
    name: string;
    kind: 'fixed' | 'movable' | 'decree';
    deletedAt: string | null;
    previousDate: string | null;
  }> = {},
) {
  return createRecord(
    {
      countryCode: overrides.countryCode ?? ('PY' as CountryCode),
      date: overrides.date ?? '2027-01-01',
      name: overrides.name ?? 'Test Holiday',
      kind: overrides.kind ?? 'fixed',
      deletedAt: overrides.deletedAt ?? null,
      previousDate: overrides.previousDate ?? null,
    },
    systemClock,
  );
}

function makeValidatedCalendar(year: number, entries: HolidayEntry[]): ValidatedCalendar {
  return {
    id: `calendar-${year}`,
    userId: 'local',
    version: `v-${year}`,
    year,
    country: 'PY',
    entries,
    isComplete: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
  };
}

async function createRatesInstitution(store: SunStore) {
  return store.saveInstitution({
    name: 'Example',
    color: '#000000',
    diaPago: 5,
    times: DEFAULT_TIMES,
    rates: {
      diurna: { semana: 10, finde: 20, feriado: 30 },
      nocturna: { semana: 10, finde: 20, feriado: 30 },
    },
  });
}

describe('24-hour shifts with incomplete holiday transfer (V5 contract)', () => {
  it('rejects shifts on blocked dates (incomplete transfer) without changing the database or outbox', async () => {
    const db = new SunDatabase(`qa-holiday-24h-${Date.now()}`);
    try {
      const store = new SunStore({ db });
      await store.refresh();
      const institution = await store.saveInstitution({
        name: 'Example',
        color: '#000000',
        diaPago: 5,
        times: DEFAULT_TIMES,
        rates: {
          diurna: { semana: 10, finde: 20, feriado: 30 },
          nocturna: { semana: 10, finde: 20, feriado: 30 },
        },
      });
      // Add an incomplete transfer: active row with previousDate but no matching tombstone
      // This makes the old date (2021-06-12) uncertain and blocked
      await db.holidays.put(
        createHolidayRow({
          date: '2021-06-14',
          name: 'Paz del Chaco (trasladado)',
          kind: 'decree',
          previousDate: '2021-06-12',
        }),
      );
      await store.refresh();

      const outbox = await db.outbox.count();
      // 2021-06-12 is now blocked due to incomplete transfer
      await expect(store.save24hGuardia(institution.id, '2021-06-12', 'nocturna')).rejects.toThrow(
        'Tarifa bloqueada',
      );
      expect(await db.guardias.count()).toBe(0);
      expect(await db.outbox.count()).toBe(outbox);
    } finally {
      await db.delete();
    }
  });

  it('allows shifts on normal dates (weekday, weekend, confirmed holiday) without validated calendar', async () => {
    const db = new SunDatabase(`qa-holiday-24h-normal-${Date.now()}`);
    try {
      const store = new SunStore({ db });
      await store.refresh();
      const institution = await store.saveInstitution({
        name: 'Example',
        color: '#000000',
        diaPago: 5,
        times: DEFAULT_TIMES,
        rates: {
          diurna: { semana: 10, finde: 20, feriado: 30 },
          nocturna: { semana: 10, finde: 20, feriado: 30 },
        },
      });
      const outbox = await db.outbox.count();
      // 2026-12-31 is a Thursday (weekday), 2027-01-01 is a Friday under the manual policy
      // Both should work without a validated calendar
      const pair = await store.save24hGuardia(institution.id, '2026-12-31', 'nocturna');
      expect(pair).toHaveLength(2);
      expect(pair[0].tipoDia).toBe('semana');
      expect(pair[1].tipoDia).toBe('semana');
      expect(await db.guardias.count()).toBe(2);
      expect(await db.outbox.count()).toBe(outbox + 2);
    } finally {
      await db.delete();
    }
  });
});

describe('payment with incomplete holiday transfer (V5 contract)', () => {
  it('rejects payment when batch contains a blocked date (incomplete transfer)', async () => {
    const db = new SunDatabase(`qa-holiday-payment-${Date.now()}`);
    try {
      const store = new SunStore({ db });
      await store.refresh();
      const institution = await store.saveInstitution({
        name: 'Example',
        color: '#000000',
        diaPago: 5,
        times: DEFAULT_TIMES,
        rates: {
          diurna: { semana: 10, finde: 20, feriado: 30 },
          nocturna: { semana: 10, finde: 20, feriado: 30 },
        },
      });
      // Add an incomplete transfer that blocks 2026-12-08
      await db.holidays.put(
        createHolidayRow({
          date: '2026-12-09',
          name: 'Trasladado',
          kind: 'decree',
          previousDate: '2026-12-08',
        }),
      );
      await store.refresh();

      const saved = createRecord({
        institutionId: institution.id,
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        jornada: 'diurna' as const,
        tipoDia: 'semana' as const,
        holidayName: null,
        hours: 12,
        rate: 10,
        suggestedAmount: 120,
        amount: 120,
        amountIsManual: false,
        note: 'historical',
      });
      await db.guardias.put(saved);
      await store.refresh();

      const outbox = await db.outbox.count();
      // 2026-12-08 is now blocked due to incomplete transfer
      await expect(
        store.markBatchPaid(institution.id, '2026-12', { paidOn: '2026-12-10' }),
      ).rejects.toThrow('Tarifa bloqueada');
      expect(await db.cobros.count()).toBe(0);
      expect(await db.outbox.count()).toBe(outbox);
      expect(await db.guardias.get(saved.id)).toEqual(saved);
    } finally {
      await db.delete();
    }
  });

  it('allows payment when batch has no blocked dates (normal dates work without validated calendar)', async () => {
    const db = new SunDatabase(`qa-holiday-payment-normal-${Date.now()}`);
    try {
      const store = new SunStore({ db });
      await store.refresh();
      const institution = await store.saveInstitution({
        name: 'Example',
        color: '#000000',
        diaPago: 5,
        times: DEFAULT_TIMES,
        rates: {
          diurna: { semana: 10, finde: 20, feriado: 30 },
          nocturna: { semana: 10, finde: 20, feriado: 30 },
        },
      });
      // 2026-12-08 is Virgen de Caacupé (confirmed default holiday) - not blocked
      const saved = createRecord({
        institutionId: institution.id,
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        jornada: 'diurna' as const,
        tipoDia: 'feriado' as const,
        holidayName: 'Virgen de Caacupé',
        hours: 12,
        rate: 30,
        suggestedAmount: 360,
        amount: 360,
        amountIsManual: false,
        note: 'historical',
      });
      await db.guardias.put(saved);
      await store.refresh();

      const outbox = await db.outbox.count();
      // Should work - no blocked dates in this batch
      const payment = await store.markBatchPaid(institution.id, '2026-12', {
        paidOn: '2026-12-10',
      });
      expect(payment).toBeDefined();
      expect(await db.cobros.count()).toBe(1);
      expect(await db.outbox.count()).toBe(outbox + 1);
      expect(await db.guardias.get(saved.id)).toEqual(saved);
    } finally {
      await db.delete();
    }
  });

  it('rolls back payment when queuing fails even with a validated calendar', async () => {
    const db = new SunDatabase(`qa-holiday-payment-rollback-${Date.now()}`);
    try {
      const store = new SunStore({ db });
      await store.refresh();
      const institution = await store.saveInstitution({
        name: 'Example',
        color: '#000000',
        diaPago: 5,
        times: DEFAULT_TIMES,
        rates: {
          diurna: { semana: 10, finde: 20, feriado: 30 },
          nocturna: { semana: 10, finde: 20, feriado: 30 },
        },
      });
      const saved = createRecord({
        institutionId: institution.id,
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        jornada: 'diurna' as const,
        tipoDia: 'semana' as const,
        holidayName: null,
        hours: 12,
        rate: 10,
        suggestedAmount: 120,
        amount: 120,
        amountIsManual: false,
        note: 'historical',
      });
      await db.guardias.put(saved);
      await db.validatedCalendars.put({
        id: 'calendar',
        userId: 'local',
        version: '1',
        year: 2026,
        country: 'PY',
        entries: [],
        isComplete: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
      });
      await store.refresh();
      const outbox = await db.outbox.count();
      const original = db.outbox.add;
      db.outbox.add = (() => {
        throw new Error('queue failure');
      }) as typeof db.outbox.add;
      await expect(
        store.markBatchPaid(institution.id, '2026-12', { paidOn: '2026-12-10' }),
      ).rejects.toThrow('queue failure');
      db.outbox.add = original;
      expect(await db.cobros.count()).toBe(0);
      expect(await db.outbox.count()).toBe(outbox);
      expect(await db.guardias.get(saved.id)).toEqual(saved);
      const payment = await store.markBatchPaid(institution.id, '2026-12', {
        paidOn: '2026-12-10',
      });
      expect(await db.cobros.get(payment.id)).toEqual(payment);
      expect(await db.outbox.count()).toBe(outbox + 1);
      expect(await db.guardias.get(saved.id)).toEqual(saved);
    } finally {
      await db.delete();
    }
  });
});

describe('user-edited annual holiday list', () => {
  it('uses the selected year when creating a shift', async () => {
    const db = new SunDatabase(`qa-holiday-year-${Date.now()}`);
    try {
      const store = new SunStore({ db, nowDate: () => new Date('2026-06-01T12:00:00Z') });
      await store.refresh();
      const institution = await store.saveInstitution({
        name: 'Example',
        color: '#000000',
        diaPago: 5,
        times: DEFAULT_TIMES,
        rates: {
          diurna: { semana: 10, finde: 20, feriado: 30 },
          nocturna: { semana: 10, finde: 20, feriado: 30 },
        },
      });
      await store.setValidatedCalendar({
        id: 'cal-2021',
        userId: 'local',
        version: '1',
        year: 2021,
        country: 'PY',
        entries: [{ date: '2021-06-14', name: 'Puente', kind: 'decree' }],
        isComplete: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
      });
      const guardia = await store.saveGuardia(institution.id, {
        date: '2021-06-14',
        start: '07:00',
        end: '19:00',
      });
      expect(guardia.tipoDia).toBe('feriado');
    } finally {
      await db.delete();
    }
  });
  it('uses the target year calendar when moving a shift', async () => {
    const db = new SunDatabase(`qa-holiday-move-year-${Date.now()}`);
    try {
      const store = new SunStore({ db, nowDate: () => new Date('2026-06-01T12:00:00Z') });
      await store.refresh();
      const institution = await createRatesInstitution(store);
      await db.validatedCalendars.bulkPut([
        makeValidatedCalendar(2026, []),
        makeValidatedCalendar(2021, [{ date: '2021-06-14', name: 'Puente 2021', kind: 'decree' }]),
      ]);
      await store.refresh();
      const original = await store.saveGuardia(institution.id, {
        date: '2026-12-01',
        start: '07:00',
        end: '19:00',
      });

      const { after } = await store.moveGuardia(original.id, '2021-06-14');

      expect(after.tipoDia).toBe('feriado');
      expect(after.holidayName).toBe('Puente 2021');
    } finally {
      await db.delete();
    }
  });

  it('uses the calendar of each date when saving a batch', async () => {
    const db = new SunDatabase(`qa-holiday-batch-year-${Date.now()}`);
    try {
      const store = new SunStore({ db, nowDate: () => new Date('2026-06-01T12:00:00Z') });
      await store.refresh();
      const institution = await createRatesInstitution(store);
      await db.validatedCalendars.bulkPut([
        makeValidatedCalendar(2026, []),
        makeValidatedCalendar(2021, [{ date: '2021-06-14', name: 'Puente 2021', kind: 'decree' }]),
      ]);
      await store.refresh();

      const [guardia] = await store.saveGuardiasBatch({
        institutionId: institution.id,
        dates: ['2021-06-14'],
        blockMode: 'diurna',
        start: '07:00',
        end: '19:00',
      });

      expect(guardia?.tipoDia).toBe('feriado');
      expect(guardia?.holidayName).toBe('Puente 2021');
    } finally {
      await db.delete();
    }
  });

  it('uses separate calendars for the two sides of a 24-hour shift across years', async () => {
    const db = new SunDatabase(`qa-holiday-24h-two-years-${Date.now()}`);
    try {
      const store = new SunStore({ db, nowDate: () => new Date('2026-06-01T12:00:00Z') });
      await store.refresh();
      const institution = await createRatesInstitution(store);
      await db.validatedCalendars.bulkPut([
        makeValidatedCalendar(2026, []),
        makeValidatedCalendar(2027, []),
      ]);
      await store.refresh();

      const pair = await store.save24hGuardia(institution.id, '2026-12-31', 'nocturna');

      expect(pair[0].tipoDia).toBe('semana');
      expect(pair[1].tipoDia).toBe('semana');
      expect(pair[1].holidayName).toBeNull();
    } finally {
      await db.delete();
    }
  });

  it('keeps historical amounts and updates the listed holiday on the device', async () => {
    const db = new SunDatabase(`qa-holiday-edit-${Date.now()}`);
    try {
      const store = new SunStore({ db });
      await store.refresh();
      const historical = createRecord({
        institutionId: 'example',
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        jornada: 'diurna' as const,
        tipoDia: 'feriado' as const,
        holidayName: 'Example',
        hours: 12,
        rate: 30,
        suggestedAmount: 360,
        amount: 360,
        amountIsManual: false,
        note: 'historical',
      });
      await db.guardias.put(historical);
      const calendar = {
        id: 'calendar',
        userId: 'local',
        version: '1',
        year: 2026,
        country: 'PY' as const,
        entries: [{ date: '2026-12-07', name: 'Puente', kind: 'decree' as const }],
        isComplete: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
      };
      await store.setValidatedCalendar(calendar);
      expect((await db.validatedCalendars.get('calendar'))?.entries).toEqual(calendar.entries);
      expect(store.getSnapshot().ratingContext.holidays('2026-12-07')).toBe('Puente');
      expect(await db.guardias.get(historical.id)).toEqual(historical);
    } finally {
      await db.delete();
    }
  });
});
