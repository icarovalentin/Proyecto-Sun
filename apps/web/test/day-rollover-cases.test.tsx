// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { calculateTipoDia, paraguayHolidays, todayIn, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { DAY_ROLLOVER_CHECK_MS, useDayRollover } from '../src/data/useDayRollover';
import { daysSinceDeletion } from '../src/screens/PapeleraScreen';

// EX-10: more cases for "today" when the app stays open across days.
// Asunción is UTC-3 all year, so local midnight is 03:00Z.

const dbs: SunDatabase[] = [];
let seq = 0;

afterEach(async () => {
  vi.useRealTimers();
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
