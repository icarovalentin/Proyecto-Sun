// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { planReminders, startMinute } from '@sun/core';
import { createTranslator } from '@sun/i18n';
import { act, renderHook } from '@testing-library/react';
import {
  buildScheduledReminders,
  quietHoursOf,
  REMINDER_SYNC_RETRY_MS,
  useReminderSync,
} from '../src/reminders/ReminderScheduler';
import type { ReminderPlatform, ScheduledReminder } from '../src/reminders/platform';
import { civilMinuteNow, epochMsOfCivilMinute } from '../src/reminders/clock';
import { webReminderPlatform } from '../src/reminders/platform';

const t = createTranslator('PY', 'es-PY');
const inst = [{ id: 'ips', name: 'IPS Ingavi' }];
const g = (date: string, start: string, end = '07:00') => ({
  id: 'a',
  institutionId: 'ips',
  date,
  start,
  end,
  deletedAt: null,
});
const now = startMinute('2026-12-18', '10:00');

describe('V11-1 scheduler', () => {
  it('builds the notification for 2 h before, in es-PY', () => {
    const plan = planReminders({
      guardias: [g('2026-12-18', '19:00')],
      institutions: inst,
      nowMinute: now,
    });
    const [r] = buildScheduledReminders(plan.scheduled, t);
    expect(r?.title).toBe('Guardia en 2 horas');
    expect(r?.body).toBe('IPS Ingavi · 19:00 → 07:00');
    expect(r?.at).toBe(new Date(2026, 11, 18, 17, 0).getTime());
  });

  it('moving a guardia changes what gets scheduled, with the same id', () => {
    const before = buildScheduledReminders(
      planReminders({ guardias: [g('2026-12-18', '19:00')], institutions: inst, nowMinute: now })
        .scheduled,
      t,
    );
    const after = buildScheduledReminders(
      planReminders({ guardias: [g('2026-12-19', '13:00')], institutions: inst, nowMinute: now })
        .scheduled,
      t,
    );
    expect(after[0]?.id).toBe(before[0]?.id);
    expect(after[0]?.at).toBe(new Date(2026, 11, 19, 11, 0).getTime());
    expect(after[0]?.at).not.toBe(before[0]?.at);
  });

  it('quiet hours are off unless enabled with valid times', () => {
    expect(quietHoursOf(false, '22:00', '07:00')).toBeNull();
    expect(quietHoursOf(true, '22:00', '07:00')).toEqual({ start: '22:00', end: '07:00' });
    expect(quietHoursOf(true, '25:00', '07:00')).toBeNull();
  });

  it('civil minutes round-trip through the device clock', () => {
    const d = new Date(2026, 11, 18, 17, 30);
    expect(epochMsOfCivilMinute(civilMinuteNow(d))).toBe(d.getTime());
  });
});

describe('V11-1 web platform', () => {
  function fakeClock() {
    let t = 0;
    let seq = 0;
    const queue = new Map<number, { at: number; fn: () => void }>();
    return {
      now: () => t,
      setTimeout: (fn: () => void, ms: number) => {
        seq += 1;
        queue.set(seq, { at: t + ms, fn });
        return seq;
      },
      clearTimeout: (h: unknown) => void queue.delete(h as number),
      advance(ms: number) {
        const end = t + ms;
        for (;;) {
          const next = [...queue.entries()].sort((a, b) => a[1].at - b[1].at)[0];
          if (!next || next[1].at > end) break;
          queue.delete(next[0]);
          t = next[1].at;
          next[1].fn();
        }
        t = end;
      },
    };
  }

  it.each(['worker', 'page', 'failure'])('drops cancelled reminders via %s', async (route) => {
    const clock = fakeClock();
    const shown: string[] = [];
    class PageNotification {
      static permission = 'granted';
      static requestPermission = async () => 'granted';
      constructor(title: string) {
        shown.push(title);
      }
    }
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = false;
    const platform = webReminderPlatform({
      ...clock,
      Notification: PageNotification,
      getRegistration: async () => {
        started = true;
        if (route !== 'failure') await gate;
        if (route === 'page') return undefined;
        return {
          async showNotification(title) {
            if (route === 'failure') {
              await gate;
              throw new Error('worker unavailable');
            }
            shown.push(title);
          },
        };
      },
    });
    await platform.sync([{ id: 1, at: 1, title: 'old', body: '' }]);
    clock.advance(1);
    await Promise.resolve();
    expect(started).toBe(true);
    await platform.sync([]);
    release();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(shown).toEqual([]);
    await platform.sync([{ id: 1, at: 2, title: 'new', body: '' }]);
    clock.advance(1);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(shown).toEqual(['new']);
  });

  it('a reminder more than 24 h ahead still fires while the app stays open', async () => {
    const clock = fakeClock();
    const shown: string[] = [];
    class FakeNotification {
      static permission = 'granted';
      static requestPermission = async () => 'granted';
      constructor(title: string) {
        shown.push(title);
      }
    }
    const platform = webReminderPlatform({ ...clock, Notification: FakeNotification });
    const hour = 3_600_000;
    await platform.sync([{ id: 1, at: 72 * hour, title: 'Guardia en 2 horas', body: '' }]);
    clock.advance(71 * hour);
    expect(shown).toEqual([]);
    clock.advance(2 * hour);
    await Promise.resolve();
    await Promise.resolve();
    expect(shown).toEqual(['Guardia en 2 horas']);
  });
});

describe('V11-1 account switch', () => {
  it('does not clear reminders while permission is loading', () => {
    const calls: number[][] = [];
    const platform: ReminderPlatform = {
      permission: async () => 'granted',
      request: async () => 'granted',
      sync: async (list) => void calls.push(list.map((r) => r.id)),
      subscribe: () => () => {},
    };
    const scope = {};
    const { rerender } = renderHook(
      ({ ready }: { ready: boolean }) => useReminderSync(platform, scope, [], ready),
      { initialProps: { ready: false } },
    );
    expect(calls).toEqual([]);
    rerender({ ready: true });
    expect(calls).toEqual([[]]);
  });

  it('drops the previous account reminders as soon as the account changes', () => {
    const calls: number[][] = [];
    const platform: ReminderPlatform = {
      permission: async () => 'granted',
      request: async () => 'granted',
      sync: async (list) => void calls.push(list.map((r) => r.id)),
      subscribe: () => () => {},
    };
    const a: ScheduledReminder[] = [{ id: 7, at: 1, title: 'a', body: 'a' }];
    const { rerender } = renderHook(
      ({ scope, list }: { scope: object; list: ScheduledReminder[] }) =>
        useReminderSync(platform, scope, list),
      { initialProps: { scope: { account: 'A' }, list: a } },
    );
    expect(calls).toEqual([[7]]);
    rerender({ scope: { account: 'B' }, list: a });
    expect(calls).toEqual([[7], [], [7]]);
    rerender({ scope: { account: 'C' }, list: [] });
    expect(calls.at(-1)).toEqual([]);
  });
});

describe('V11-1 startup and sync failures', () => {
  const reminder: ScheduledReminder[] = [{ id: 7, at: 1, title: 'a', body: 'a' }];

  it('writes nothing until permission and data are ready, then syncs with the owner', async () => {
    const calls: Array<{ ids: number[]; owner?: string }> = [];
    const platform: ReminderPlatform = {
      permission: async () => 'granted',
      request: async () => 'granted',
      sync: async (list, options) =>
        void calls.push({ ids: list.map((r) => r.id), owner: options?.owner }),
      subscribe: () => () => {},
    };
    const scope = {};
    const { rerender } = renderHook(
      ({ ready }: { ready: boolean }) =>
        useReminderSync(platform, scope, reminder, ready, 'acct-a'),
      { initialProps: { ready: false } },
    );
    expect(calls).toEqual([]);
    rerender({ ready: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(calls).toEqual([{ ids: [7], owner: 'acct-a' }]);
  });

  it('resyncs when only the reminder title changes', () => {
    const calls: Array<{ id: number; title: string }> = [];
    const platform: ReminderPlatform = {
      permission: async () => 'granted',
      request: async () => 'granted',
      sync: async (list) => void calls.push(...list.map((r) => ({ id: r.id, title: r.title }))),
      subscribe: () => () => {},
    };
    const scope = {};
    const { rerender } = renderHook(
      ({ list }: { list: ScheduledReminder[] }) =>
        useReminderSync(platform, scope, list, true, 'acct-a'),
      { initialProps: { list: [{ id: 7, at: 1, title: 'A', body: 'same' }] } },
    );
    expect(calls).toEqual([{ id: 7, title: 'A' }]);
    rerender({ list: [{ id: 7, at: 1, title: 'B', body: 'same' }] });
    expect(calls).toEqual([
      { id: 7, title: 'A' },
      { id: 7, title: 'B' },
    ]);
  });

  it('retries a failed sync and stops after it succeeds', async () => {
    vi.useFakeTimers();
    try {
      const sync = vi.fn<ReminderPlatform['sync']>();
      sync.mockRejectedValueOnce(new Error('bridge down')).mockResolvedValue(undefined);
      const platform: ReminderPlatform = {
        permission: async () => 'granted',
        request: async () => 'granted',
        sync,
        subscribe: () => () => {},
      };
      const scope = {};
      renderHook(() => useReminderSync(platform, scope, reminder, true, 'acct-a'));
      expect(sync).toHaveBeenCalledTimes(1);
      await act(async () => {
        await Promise.resolve();
      });
      expect(sync).toHaveBeenCalledTimes(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REMINDER_SYNC_RETRY_MS);
      });
      expect(sync).toHaveBeenCalledTimes(2);
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REMINDER_SYNC_RETRY_MS * 2);
      });
      expect(sync).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
