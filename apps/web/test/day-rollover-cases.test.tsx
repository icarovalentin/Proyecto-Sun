// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import {
  calculateTipoDia,
  COUNTRIES,
  DEFAULT_TIMES,
  formatMoney,
  paraguayHolidays,
  todayIn,
  type Clock,
} from '@sun/core';
import { SunDatabase } from '@sun/data';
import { buildMonthGrid, monthSummary } from '../src/calendar/calendarModel';
import { SunStore } from '../src/data/store';
import { SunProvider } from '../src/data/SunContext';
import { DAY_ROLLOVER_CHECK_MS, useDayRollover } from '../src/data/useDayRollover';
import { evaluateRegistro } from '../src/guardias/registroModel';
import { GuardiaDetalleScreen } from '../src/screens/GuardiaDetalleScreen';
import { daysSinceDeletion } from '../src/screens/PapeleraScreen';
import { RegistroScreen } from '../src/screens/RegistroScreen';

// EX-10: more cases for "today" when the app stays open across days.
// Asunción is UTC-3 all year, so local midnight is 03:00Z.

const dbs: SunDatabase[] = [];
let seq = 0;

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setVisibility('visible');
  for (const db of dbs.splice(0)) await db.delete();
});

function setVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
}

function makeStore(start: string) {
  let now = new Date(start);
  const db = new SunDatabase(`sun-day-rollover-cases-${++seq}`);
  dbs.push(db);
  const clock: Clock = { now: () => now.toISOString() };
  const store = new SunStore({ db, clock, nowDate: () => now });
  return {
    store,
    setNow: (iso: string) => {
      now = new Date(iso);
    },
  };
}

describe('store: today across days', () => {
  it('does nothing before the first load', () => {
    const { store, setNow } = makeStore('2026-12-03T00:00:00Z');
    setNow('2026-12-04T12:00:00Z');
    expect(store.refreshIfDayChanged()).toBeNull();
  });

  it('keeps the same day up to 23:59 local time', async () => {
    const { store, setNow } = makeStore('2026-12-02T03:00:00Z');
    await store.refresh();
    expect(store.getSnapshot().today).toBe('2026-12-02');
    setNow('2026-12-03T02:59:59Z');
    expect(store.refreshIfDayChanged()).toBeNull();
    expect(store.getSnapshot().today).toBe('2026-12-02');
  });

  it('changes the day at local midnight, not at UTC midnight', async () => {
    const { store, setNow } = makeStore('2026-12-02T23:59:00Z');
    await store.refresh();
    setNow('2026-12-03T00:01:00Z');
    expect(store.refreshIfDayChanged()).toBeNull();
    setNow('2026-12-03T03:00:00Z');
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2026-12-03');
  });

  it('jumps straight to the right day after the phone slept for several days', async () => {
    const { store, setNow } = makeStore('2026-12-02T15:00:00Z');
    await store.refresh();
    setNow('2026-12-06T15:00:00Z');
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2026-12-06');
    expect(store.refreshIfDayChanged()).toBeNull();
  });

  it('follows the clock back when the phone date is moved to an earlier day', async () => {
    const { store, setNow } = makeStore('2026-12-05T15:00:00Z');
    await store.refresh();
    setNow('2026-12-04T15:00:00Z');
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2026-12-04');
  });

  it('crosses the new year', async () => {
    const { store, setNow } = makeStore('2027-01-01T02:30:00Z');
    await store.refresh();
    expect(store.getSnapshot().today).toBe('2026-12-31');
    setNow('2027-01-01T03:05:00Z');
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2027-01-01');
  });

  it('crosses the end of February in a leap year', async () => {
    const { store, setNow } = makeStore('2028-02-29T12:00:00Z');
    await store.refresh();
    expect(store.getSnapshot().today).toBe('2028-02-29');
    setNow('2028-03-01T03:00:00Z');
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2028-03-01');
  });

  it('tells subscribers when the day changes', async () => {
    const { store, setNow } = makeStore('2026-12-02T15:00:00Z');
    await store.refresh();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    setNow('2026-12-03T15:00:00Z');
    await store.refreshIfDayChanged();
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });
});

describe('useDayRollover: when the app checks', () => {
  it('skips the minute check while the app is in the background', () => {
    vi.useFakeTimers();
    const store = { refreshIfDayChanged: vi.fn(() => null) };
    renderHook(() => useDayRollover(store));
    setVisibility('hidden');
    vi.advanceTimersByTime(DAY_ROLLOVER_CHECK_MS * 5);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(store.refreshIfDayChanged).not.toHaveBeenCalled();
  });

  it('checks as soon as the app comes back to the screen', () => {
    vi.useFakeTimers();
    const store = { refreshIfDayChanged: vi.fn(() => null) };
    renderHook(() => useDayRollover(store));
    setVisibility('hidden');
    vi.advanceTimersByTime(DAY_ROLLOVER_CHECK_MS * 2);
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(store.refreshIfDayChanged).toHaveBeenCalledTimes(1);
  });

  it('keeps checking every minute while the app stays open', () => {
    vi.useFakeTimers();
    const store = { refreshIfDayChanged: vi.fn(() => null) };
    renderHook(() => useDayRollover(store));
    vi.advanceTimersByTime(DAY_ROLLOVER_CHECK_MS * 10);
    expect(store.refreshIfDayChanged).toHaveBeenCalledTimes(10);
  });

  it('does not break when a reload fails', async () => {
    vi.useFakeTimers();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const store = {
      refreshIfDayChanged: vi.fn(() => Promise.reject(new Error('offline'))),
    };
    renderHook(() => useDayRollover(store as never));
    vi.advanceTimersByTime(DAY_ROLLOVER_CHECK_MS);
    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();
    await Promise.resolve();
    process.off('unhandledRejection', unhandled);
    expect(store.refreshIfDayChanged).toHaveBeenCalledTimes(2);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('moves the checks to a new store and stops the old one', () => {
    vi.useFakeTimers();
    const first = { refreshIfDayChanged: vi.fn(() => null) };
    const second = { refreshIfDayChanged: vi.fn(() => null) };
    const { rerender } = renderHook(({ store }) => useDayRollover(store), {
      initialProps: { store: first },
    });
    rerender({ store: second });
    vi.advanceTimersByTime(DAY_ROLLOVER_CHECK_MS);
    window.dispatchEvent(new Event('focus'));
    expect(first.refreshIfDayChanged).not.toHaveBeenCalled();
    expect(second.refreshIfDayChanged).toHaveBeenCalledTimes(2);
  });
});

// The OpenBot's list of EX-10 cases (17/12/2026): what else depends on "today" at midnight.
describe('EX-10: other countries, past clocks and what follows today', () => {
  it('in Brazil the day also turns at São Paulo midnight (UTC-3, no summer time since 2019)', async () => {
    const { store, setNow } = makeStore('2026-12-02T15:00:00Z');
    await store.refresh();
    await store.saveProfile({ countryCode: 'BR' });
    expect(store.getSnapshot().country).toBe('BR');
    setNow('2026-12-03T02:59:00Z');
    expect(store.refreshIfDayChanged()).toBeNull();
    expect(store.getSnapshot().today).toBe('2026-12-02');
    setNow('2026-12-03T03:00:00Z');
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2026-12-03');
  });

  it('reads Asunción with the clock of each year: UTC-4 in the 2024 winter, UTC-3 since 2024', () => {
    expect(todayIn('America/Asuncion', new Date('2024-07-01T03:30:00Z'))).toBe('2024-06-30');
    expect(todayIn('America/Asuncion', new Date('2026-07-01T03:30:00Z'))).toBe('2026-07-01');
  });

  it('a guardia deleted at 23:30 reads "today" before midnight and "yesterday" after it', async () => {
    const { store, setNow } = makeStore('2026-12-03T02:40:00Z');
    await store.refresh();
    const deletedAt = '2026-12-03T02:30:00Z'; // 23:30 on 2 December in Asunción
    expect(daysSinceDeletion(deletedAt, store.getSnapshot().today, 'America/Asuncion')).toBe(0);
    setNow('2026-12-03T03:01:00Z');
    await store.refreshIfDayChanged();
    expect(daysSinceDeletion(deletedAt, store.getSnapshot().today, 'America/Asuncion')).toBe(1);
  });

  it('the day type follows the new today: Monday 7/12 is a weekday, Tuesday 8/12 a holiday', async () => {
    const table = paraguayHolidays(2026).map((h) => ({
      countryCode: 'PY' as const,
      date: h.date,
      name: h.name,
      kind: h.kind,
    }));
    const { store, setNow } = makeStore('2026-12-08T02:59:00Z');
    await store.refresh();
    const tipo = () => calculateTipoDia('PY', 2026, table, store.getSnapshot().today);
    expect(store.getSnapshot().today).toBe('2026-12-07');
    expect(tipo()).toBe('semana');
    setNow('2026-12-08T03:00:00Z');
    await store.refreshIfDayChanged();
    expect(tipo()).toBe('feriado');
  });
});

describe('EX-10: historical midnight and calendar year', () => {
  it.each([
    ['BR', '2024-07-01T03:00:00Z'],
    ['PY', '2024-07-01T04:00:00Z'],
  ] as const)('01: %s follows its profile timezone in winter', async (country, midnight) => {
    const { store, setNow } = makeStore('2024-07-01T00:00:00Z');
    await store.refresh();
    await store.saveProfile({ countryCode: country });
    expect(store.getSnapshot().today).toBe('2024-06-30');

    setNow(new Date(Date.parse(midnight) - 1000).toISOString());
    expect(store.refreshIfDayChanged()).toBeNull();
    setNow(midnight);
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2024-07-01');
    setNow('2024-07-01T04:00:00Z');
    expect(store.refreshIfDayChanged()).toBeNull();
  });

  it('03: marks November 4 once when São Paulo skips midnight', async () => {
    const { store, setNow } = makeStore('2018-11-04T02:59:59Z');
    await store.refresh();
    await store.saveProfile({ countryCode: 'BR' });
    const markedToday = () =>
      buildMonthGrid({
        period: '2018-11',
        guardias: [],
        institutionsById: new Map(),
        cobros: [],
        today: store.getSnapshot().today,
        holidays: () => null,
        filterInstitutionId: null,
      })
        .filter((cell) => cell.isToday)
        .map((cell) => cell.date);

    expect(markedToday()).toEqual(['2018-11-03']);
    setNow('2018-11-04T03:00:00Z');
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2018-11-04');
    expect(markedToday()).toEqual(['2018-11-04']);
    expect(store.refreshIfDayChanged()).toBeNull();
    expect(markedToday()).toEqual(['2018-11-04']);
  });

  it('04: waits through the repeated hour before changing the day in São Paulo', async () => {
    const { store, setNow } = makeStore('2019-02-17T01:59:59Z');
    await store.refresh();
    await store.saveProfile({ countryCode: 'BR' });
    expect(store.getSnapshot().today).toBe('2019-02-16');

    for (const instant of ['2019-02-17T02:00:00Z', '2019-02-17T02:59:59Z']) {
      setNow(instant);
      expect(store.refreshIfDayChanged()).toBeNull();
      expect(store.getSnapshot().today).toBe('2019-02-16');
    }
    setNow('2019-02-17T03:00:00Z');
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe('2019-02-17');
    expect(store.refreshIfDayChanged()).toBeNull();
  });

  it('08: queries the profile year before midnight in Asunción', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T01:00:00Z'));
    const { store } = makeStore('2027-01-01T01:00:00Z');
    await store.refresh();
    expect(store.getSnapshot().today).toBe('2026-12-31');
    expect(store.refreshIfDayChanged()).toBeNull();

    const calendar = vi.spyOn(store.repo, 'getValidatedCalendar');
    await store.refresh();
    expect(calendar).toHaveBeenCalledExactlyOnceWith('local', 'PY', 2026);
  });

  it.each([
    ['2024-10-06T04:00:00Z', '2024-10-05', '2024-10-06', '01:00'],
    ['2025-10-05T03:00:00Z', '2025-10-04', '2025-10-05', '00:00'],
    ['2024-03-24T04:00:00Z', '2024-03-23', '2024-03-24', '00:00'],
    ['2025-03-23T03:00:00Z', '2025-03-22', '2025-03-23', '00:00'],
  ])('10: Asunción changes date at %s', async (midnight, previous, next, localTime) => {
    const before = new Date(Date.parse(midnight) - 3_601_000).toISOString();
    const { store, setNow } = makeStore(before);
    await store.refresh();
    expect(store.getSnapshot().today).toBe(previous);

    for (const seconds of [3600, 1]) {
      setNow(new Date(Date.parse(midnight) - seconds * 1000).toISOString());
      expect(store.refreshIfDayChanged()).toBeNull();
      expect(store.getSnapshot().today).toBe(previous);
    }
    setNow(midnight);
    await store.refreshIfDayChanged();
    expect(store.getSnapshot().today).toBe(next);
    expect(store.refreshIfDayChanged()).toBeNull();
    const localClock = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Asuncion',
      hour: '2-digit',
      minute: '2-digit',
    });
    expect(localClock.format(new Date(midnight))).toBe(localTime);
  });
});

async function makeNightShiftStore(before: string, country: 'PY' | 'BR') {
  const harness = makeStore(before);
  await harness.store.refresh();
  await harness.store.saveProfile({ countryCode: country });
  const institution = await harness.store.saveInstitution({
    name: 'Institución ficticia EX-10',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: 55_000, feriado: 80_000 },
      nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  return { ...harness, institution };
}

describe('EX-10: overnight guardias after today changes', () => {
  it.each([
    {
      scenario: '06: New Year in Asunción',
      country: 'PY',
      before: '2027-01-01T02:59:00Z',
      after: '2027-01-01T03:01:00Z',
      date: '2026-12-31',
      nextDate: '2027-01-01',
      tipoDia: 'semana',
      amount: 720_000,
    },
    {
      scenario: '07: São Paulo enters DST',
      country: 'BR',
      before: '2018-11-04T02:59:59Z',
      after: '2018-11-04T03:00:00Z',
      date: '2018-11-03',
      nextDate: '2018-11-04',
      tipoDia: 'finde',
      amount: 816_000,
    },
    {
      scenario: '07: São Paulo leaves DST',
      country: 'BR',
      before: '2019-02-17T01:59:59Z',
      after: '2019-02-17T03:00:00Z',
      date: '2019-02-16',
      nextDate: '2019-02-17',
      tipoDia: 'finde',
      amount: 816_000,
    },
    {
      scenario: '11: weekday into holiday',
      country: 'PY',
      before: '2026-12-08T02:59:00Z',
      after: '2026-12-08T03:00:00Z',
      date: '2026-12-07',
      nextDate: '2026-12-08',
      tipoDia: 'semana',
      amount: 720_000,
    },
    {
      scenario: '11: holiday into weekday',
      country: 'PY',
      before: '2026-12-09T02:59:00Z',
      after: '2026-12-09T03:00:00Z',
      date: '2026-12-08',
      nextDate: '2026-12-09',
      tipoDia: 'feriado',
      amount: 1_080_000,
    },
  ] as const)(
    '$scenario keeps the start date and its civil-time tariff',
    async ({ country, before, after, date, nextDate, tipoDia, amount }) => {
      const { store, setNow, institution } = await makeNightShiftStore(before, country);
      expect(store.getSnapshot().today).toBe(date);

      const draft = render(
        <SunProvider store={store}>
          <RegistroScreen initialDate={date} initialBlockMode="nocturna" onNavigate={() => {}} />
        </SunProvider>,
      );
      const save = screen.getByRole('button', { name: /^(Guardar|Salvar)/ });
      const feePreview = screen.getByRole('region', { name: /vista previa|prévia do honorário/i });
      const expectedFee = formatMoney(amount, COUNTRIES[country].currency);
      expect(feePreview).toHaveTextContent(expectedFee);
      expect(save).toBeEnabled();
      await act(async () => {
        setNow(after);
        await store.refreshIfDayChanged();
      });
      expect(store.getSnapshot().today).toBe(nextDate);
      expect(feePreview).toHaveTextContent(expectedFee);
      fireEvent.click(save);

      await waitFor(() => expect(store.getSnapshot().guardias).toHaveLength(1));
      const { guardias } = store.getSnapshot();
      const [guardia] = guardias;
      expect(guardia).toMatchObject({
        institutionId: institution.id,
        date,
        start: '19:00',
        end: '07:00',
        hours: 12,
        tipoDia,
        amount,
      });

      draft.unmount();
      render(
        <SunProvider store={store}>
          <GuardiaDetalleScreen guardiaId={guardia!.id} onBack={() => {}} onNavigate={() => {}} />
        </SunProvider>,
      );
      expect(screen.getByText(/07:00 \(\+1 d[ií]a\)/)).toBeInTheDocument();

      const period = date.slice(0, 7);
      const gridFor = (gridPeriod: string) =>
        buildMonthGrid({
          period: gridPeriod,
          guardias,
          institutionsById: new Map([[institution.id, institution]]),
          cobros: [],
          today: nextDate,
          holidays: () => null,
          filterInstitutionId: null,
        });
      const grid = gridFor(period);
      expect(grid.find((cell) => cell.date === date)?.nocturnas).toEqual([guardia]);
      expect(grid.find((cell) => cell.date === nextDate)?.nocturnas).toEqual([]);
      expect(monthSummary(period, guardias, null)).toMatchObject({
        count: 1,
        hours: 12,
        total: amount,
      });
      if (nextDate.endsWith('-01-01')) {
        expect(monthSummary('2027-01', guardias, null)).toMatchObject({
          count: 0,
          hours: 0,
          total: 0,
        });
      }
    },
  );

  it.each([
    ['06:30', '12:00', 'overlap'],
    ['07:00', '13:00', 'free'],
  ] as const)('12: the next-day entry %s–%s is evaluated as %s', async (start, end, level) => {
    const { store, setNow, institution } = await makeNightShiftStore('2026-12-05T02:59:00Z', 'PY');
    const night = await store.saveGuardia(institution.id, {
      date: '2026-12-04',
      start: '19:00',
      end: '07:00',
    });

    setNow('2026-12-05T03:00:00Z');
    await store.refreshIfDayChanged();
    const state = store.getSnapshot();
    expect(state.today).toBe('2026-12-05');
    const evaluation = evaluateRegistro({
      institution,
      date: state.today,
      blockMode: 'diurna',
      start,
      end,
      startWith24: 'diurna',
      ctx: state.ratingContext,
      existingGuardias: state.guardias,
    });
    expect(evaluation.conflicts.level).toBe(level);
    expect(evaluation.conflicts.overlaps.map((guardia) => guardia.id)).toEqual(
      level === 'overlap' ? [night.id] : [],
    );
    if (level === 'free') {
      await expect(
        store.saveGuardia(institution.id, { date: state.today, start, end }),
      ).resolves.toMatchObject({ date: '2026-12-05', start: '07:00', end: '13:00' });
    }
  });
});
