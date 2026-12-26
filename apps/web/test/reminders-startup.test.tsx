// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createTranslator } from '@sun/i18n';
import type { ReminderPlatform } from '../src/reminders/platform';

const sun = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../src/data/SunContext', () => ({ useSun: () => sun.current }));

import { ReminderScheduler } from '../src/reminders/ReminderScheduler';

afterEach(() => cleanup());
afterEach(() => vi.useRealTimers());

function makeState(ready: boolean) {
  return {
    ready,
    t: createTranslator('PY'),
    prefs: {
      reminderBefore2h: true,
      reminderQuietEnabled: false,
      reminderQuietStart: '22:00',
      reminderQuietEnd: '07:00',
    },
    guardias: [],
    institutions: [],
  };
}

it.each([true, false])('handles a clock tick before delivery (native=%s)', async (native) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 26, 16, 54, 33));
  const store = { db: { accountId: 'acct-a' } };
  const base = makeState(true);
  const guardia = {
    id: 'sample',
    institutionId: 'demo',
    date: '2026-12-26',
    start: '18:55',
    end: '20:00',
    deletedAt: null,
  };
  sun.current = { state: { ...base, guardias: [guardia] }, store };
  const sync = vi.fn<ReminderPlatform['sync']>().mockResolvedValue(undefined);
  const platform: ReminderPlatform = {
    native,
    permission: async () => 'granted',
    request: async () => 'granted',
    subscribe: () => () => {},
    sync,
  };
  const view = render(<ReminderScheduler platform={platform} />);
  await act(async () => {});
  expect(sync.mock.lastCall?.[0]).toHaveLength(1);

  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(sync.mock.lastCall?.[0]).toHaveLength(native ? 1 : 0);

  sun.current = { state: { ...base, guardias: [{ ...guardia, start: '19:00' }] }, store };
  await act(async () => view.rerender(<ReminderScheduler platform={platform} />));
  expect(sync.mock.lastCall?.[0][0]?.at).toBe(new Date(2026, 11, 26, 17).getTime());

  sun.current = { state: base, store };
  await act(async () => view.rerender(<ReminderScheduler platform={platform} />));
  expect(sync.mock.lastCall?.[0]).toEqual([]);
});

it('clears a due reminder when Android notification permission is revoked', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 26, 16, 54, 33));
  let permission: 'granted' | 'denied' = 'granted';
  let refresh = () => {};
  const sync = vi.fn<ReminderPlatform['sync']>().mockResolvedValue(undefined);
  sun.current = {
    store: { db: { accountId: 'acct-a' } },
    state: {
      ...makeState(true),
      guardias: [
        { id: 'sample', institutionId: 'demo', date: '2026-12-26', start: '18:55', end: '20:00' },
      ],
    },
  };
  const platform: ReminderPlatform = {
    native: true,
    permission: async () => permission,
    request: async () => permission,
    subscribe: (listener) => {
      refresh = listener;
      return () => {};
    },
    sync,
  };
  render(<ReminderScheduler platform={platform} />);
  await act(async () => {});
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(sync.mock.lastCall?.[0]).toHaveLength(1);
  permission = 'denied';
  await act(async () => refresh());
  expect(sync.mock.lastCall?.[0]).toEqual([]);
});

it('does not clear or arm alarms before permission and account data finish loading', async () => {
  let resolvePermission!: (state: 'granted') => void;
  const calls: Array<{ ids: number[]; owner?: string }> = [];
  const platform: ReminderPlatform = {
    native: true,
    permission: () =>
      new Promise((resolve) => {
        resolvePermission = resolve;
      }),
    request: async () => 'granted',
    sync: async (list, options) =>
      void calls.push({ ids: list.map((r) => r.id), owner: options?.owner }),
    subscribe: () => () => {},
  };

  const store = { db: { accountId: 'acct-a' } };
  sun.current = { state: makeState(false), store };
  const view = render(<ReminderScheduler platform={platform} />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(calls).toEqual([]);

  // Account data loaded (same store), but the permission is still unknown: nothing is written.
  sun.current = { state: makeState(true), store };
  view.rerender(<ReminderScheduler platform={platform} />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(calls).toEqual([]);

  // Permission arrives: the first write happens once, owned by the account.
  await act(async () => {
    resolvePermission('granted');
    await Promise.resolve();
  });
  expect(calls).toEqual([{ ids: [], owner: 'acct-a' }]);
});

function localDateAfter(days: number): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

it('sends a wider native reserve so reminders beyond 48 and 30 days can refill', async () => {
  const guardias = Array.from({ length: 60 }, (_, i) => ({
    id: `reserve-${i}`,
    institutionId: 'ips',
    date: localDateAfter(i + 1),
    start: '12:00',
    end: '19:00',
    deletedAt: null,
  }));
  const base = makeState(true);
  sun.current = {
    state: { ...base, guardias, institutions: [{ id: 'ips', name: 'IPS' }] },
    store: { db: { accountId: 'acct-a' } },
  };
  const collect = (native: boolean) => {
    const calls: number[][] = [];
    const platform: ReminderPlatform = {
      ...(native ? { native: true } : {}),
      permission: async () => 'granted',
      request: async () => 'granted',
      sync: async (list) => void calls.push(list.map((r) => r.id)),
      subscribe: () => () => {},
    };
    return { calls, platform };
  };

  const native = collect(true);
  render(<ReminderScheduler platform={native.platform} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(native.calls[0]).toHaveLength(60);
  cleanup();

  const web = collect(false);
  render(<ReminderScheduler platform={web.platform} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(web.calls[0]?.length ?? 0).toBeLessThan(60);
});
