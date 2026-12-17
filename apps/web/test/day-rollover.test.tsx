// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { DAY_ROLLOVER_CHECK_MS, useDayRollover } from '../src/data/useDayRollover';

const dbs: SunDatabase[] = [];
let seq = 0;

afterEach(async () => {
  vi.useRealTimers();
  for (const db of dbs.splice(0)) await db.delete();
});

function makeStore(start: string) {
  let now = new Date(start);
  const db = new SunDatabase(`sun-day-rollover-${++seq}`);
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

describe('today after midnight', () => {
  it('reloads only when the local day changed', async () => {
    // 21:00 in Asunción (UTC-3) on December 2.
    const { store, setNow } = makeStore('2026-12-03T00:00:00Z');
    await store.refresh();
    expect(store.getSnapshot().today).toBe('2026-12-02');

    setNow('2026-12-03T02:59:00Z');
    expect(store.refreshIfDayChanged()).toBeNull();

    setNow('2026-12-03T03:01:00Z');
    const reload = store.refreshIfDayChanged();
    expect(reload).not.toBeNull();
    await reload;
    expect(store.getSnapshot().today).toBe('2026-12-03');
    expect(store.refreshIfDayChanged()).toBeNull();
  });

  it('checks once a minute and when the app comes back to the foreground', () => {
    vi.useFakeTimers();
    const store = { refreshIfDayChanged: vi.fn(() => null) };
    const { unmount } = renderHook(() => useDayRollover(store));
    expect(store.refreshIfDayChanged).not.toHaveBeenCalled();

    vi.advanceTimersByTime(DAY_ROLLOVER_CHECK_MS);
    expect(store.refreshIfDayChanged).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    expect(store.refreshIfDayChanged).toHaveBeenCalledTimes(3);

    unmount();
    vi.advanceTimersByTime(DAY_ROLLOVER_CHECK_MS * 3);
    expect(store.refreshIfDayChanged).toHaveBeenCalledTimes(3);
  });
});
