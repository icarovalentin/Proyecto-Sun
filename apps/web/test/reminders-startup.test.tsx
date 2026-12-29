// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createTranslator } from '@sun/i18n';
import type { ReminderPlatform, ScheduledReminder } from '../src/reminders/platform';

const sun = vi.hoisted(() => ({ current: null as unknown }));
const noAuth = { client: null, user: null };
vi.mock('../src/data/SunContext', () => ({
  useSun: () => ({ auth: noAuth, ...(sun.current as object) }),
}));

import { ReminderScheduler } from '../src/reminders/ReminderScheduler';
import {
  nativeReminderPlatform,
  type SunRemindersPluginApi,
} from '../src/reminders/nativePlatform';

afterEach(() => cleanup());
afterEach(() => vi.useRealTimers());

function makeState(ready: boolean) {
  return {
    ready,
    t: createTranslator('PY'),
    prefs: {
      reminderBefore2h: true,
    },
    guardias: [],
    institutions: [],
  };
}

/** The 2 h reminders of a list: Android also gets the 12 h ones that may still be waiting. */
const twoHours = (list: readonly ScheduledReminder[] = []) =>
  list.filter((r) => r.title === 'Guardia en 2 horas');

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
  expect(twoHours(sync.mock.lastCall?.[0])).toHaveLength(1);

  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(twoHours(sync.mock.lastCall?.[0])).toHaveLength(native ? 1 : 0);

  sun.current = { state: { ...base, guardias: [{ ...guardia, start: '19:00' }] }, store };
  await act(async () => view.rerender(<ReminderScheduler platform={platform} />));
  expect(twoHours(sync.mock.lastCall?.[0])[0]?.at).toBe(new Date(2026, 11, 26, 17).getTime());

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

it.each([false, true])(
  'sends the future reserve alongside due candidates (existing agenda=%s)',
  async (existingAgenda) => {
    vi.useFakeTimers();
    vi.setSystemTime(
      existingAgenda ? new Date(2026, 11, 26, 9, 58, 33) : new Date(2026, 11, 26, 10),
    );
    const store = { db: { accountId: 'acct-a' } };
    const base = makeState(true);
    const due = {
      id: 'due-0',
      institutionId: 'demo',
      date: '2026-12-26',
      start: '11:59',
      end: '14:00',
    };
    const future = { ...due, id: 'future', start: '12:01' };
    const other = { ...due, id: 'other', start: '12:02' };
    const guardias = Array.from({ length: 500 }, (_, i) => ({ ...due, id: `due-${i}` }));
    sun.current = {
      state: { ...base, guardias: existingAgenda ? [due, future, other] : [...guardias, future] },
      store,
    };
    const sync = vi.fn<SunRemindersPluginApi['sync']>().mockResolvedValue(undefined);
    const platform = nativeReminderPlatform({
      plugin: {
        permission: async () => ({ state: 'granted' }),
        request: async () => ({ state: 'granted' }),
        sync,
      },
    });
    const view = render(<ReminderScheduler platform={platform} />);
    await act(async () => {});
    expect(sync).toHaveBeenCalledTimes(1);

    if (existingAgenda) {
      await act(async () => vi.advanceTimersByTimeAsync(120_000));
      const moved = { ...other, start: '12:03' };
      sun.current = { state: { ...base, guardias: [...guardias, future, moved] }, store };
      await act(async () => view.rerender(<ReminderScheduler platform={platform} />));
    }

    expect(twoHours(sync.mock.lastCall?.[0].reminders).map((r) => r.at)).toEqual([
      ...Array<number>(500).fill(new Date(2026, 11, 26, 9, 59).getTime()),
      new Date(2026, 11, 26, 10, 1).getTime(),
      ...(existingAgenda ? [new Date(2026, 11, 26, 10, 3).getTime()] : []),
    ]);
  },
);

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
  // Three per guardia; tomorrow's 24 h one may already be past, depending on the time of day.
  expect(native.calls[0]?.length).toBeGreaterThanOrEqual(178);
  cleanup();

  const web = collect(false);
  render(<ReminderScheduler platform={web.platform} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(web.calls[0]?.length ?? 0).toBeLessThan(60);
});

it('also announces the guardias of my teams, from the copy kept in the device', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 18, 10));
  const cached = JSON.stringify([
    {
      id: 'turno-1',
      teamId: 'eq',
      teamName: 'Guardia UTI',
      role: 'Médico',
      startsAt: '2026-12-20T10:00:00Z',
      endsAt: '2026-12-20T22:00:00Z',
      amount: 0,
    },
  ]);
  sun.current = {
    state: makeState(true),
    store: { db: { accountId: 'u1', meta: { get: async () => ({ value: cached }) } } },
    auth: { user: { id: 'u1' }, client: { rpc: async () => ({ data: null, error: 'offline' }) } },
  };
  const sync = vi.fn<ReminderPlatform['sync']>().mockResolvedValue(undefined);
  render(
    <ReminderScheduler
      platform={{
        native: true,
        permission: async () => 'granted',
        request: async () => 'granted',
        subscribe: () => () => {},
        sync,
      }}
    />,
  );
  await vi.waitFor(() => expect(sync).toHaveBeenCalled());
  // Nothing is written before the team guardias are known: that would drop their alarms.
  expect(sync.mock.calls[0]?.[0].map((r) => [r.title, r.body])).toEqual(
    [24, 12, 2].map((h) => [`Guardia en ${h} horas`, 'Guardia UTI · 07:00 → 19:00']),
  );
});

it.each([
  ['android with a guardia', true, true, false, 1],
  ['android without guardias', true, false, false, 0],
  ['android already asked', true, true, true, 0],
  ['browser', false, true, false, 0],
] as const)('asks for the permission by itself: %s', async (_name, native, has, asked, times) => {
  const base = makeState(true);
  const savePrefs = vi.fn(async () => ({}));
  const guardia = {
    id: 'a',
    institutionId: 'ips',
    date: localDateAfter(3),
    start: '07:00',
    end: '19:00',
  };
  sun.current = {
    state: {
      ...base,
      prefs: { ...base.prefs, reminderAsked: asked },
      guardias: has ? [guardia] : [],
    },
    store: { db: { accountId: 'acct-a' }, savePrefs },
  };
  const request = vi.fn(async () => 'granted' as const);
  render(
    <ReminderScheduler
      platform={{
        native,
        permission: async () => 'default',
        request,
        subscribe: () => () => {},
        sync: async () => {},
      }}
    />,
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(request).toHaveBeenCalledTimes(times);
  expect(savePrefs).toHaveBeenCalledTimes(times);
});
