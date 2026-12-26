import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isHHMM, planReminders, type PlannedReminder, type QuietHours } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { useSun } from '../data/SunContext';
import type { DevicePrefs } from '../data/store';
import { civilMinuteNow, epochMsOfCivilMinute } from './clock';
import {
  getReminderPlatform,
  type ReminderPermission,
  type ReminderPlatform,
  type ScheduledReminder,
} from './platform';

export function quietHoursOf(enabled: boolean, start: string, end: string): QuietHours | null {
  if (!enabled) return null;
  return isHHMM(start) && isHHMM(end) ? { start, end } : null;
}

export function quietFromPrefs(prefs: DevicePrefs): QuietHours | null {
  return quietHoursOf(prefs.reminderQuietEnabled, prefs.reminderQuietStart, prefs.reminderQuietEnd);
}

/** The device-local civil minute, refreshed every `intervalMs`. */
export function useNowMinute(intervalMs = 60_000): number {
  const [minute, setMinute] = useState(() => civilMinuteNow());
  useEffect(() => {
    const id = setInterval(() => setMinute(civilMinuteNow()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return minute;
}

/** Current notification permission, re-read whenever the platform says it may have changed. */
export function useReminderPermission(
  platform: ReminderPlatform,
): [ReminderPermission, () => void, boolean] {
  const [permission, setPermission] = useState<ReminderPermission>('default');
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(() => {
    void platform.permission().then(
      (value) => {
        setPermission(value);
        setLoaded(true);
      },
      () => {
        setPermission('unsupported');
        setLoaded(true);
      },
    );
  }, [platform]);
  useEffect(() => {
    refresh();
    const off = platform.subscribe(refresh);
    const onFocus = () => refresh();
    globalThis.addEventListener?.('focus', onFocus);
    return () => {
      off();
      globalThis.removeEventListener?.('focus', onFocus);
    };
  }, [platform, refresh]);
  return [permission, refresh, loaded];
}

/** Turns planned reminders into what the platform shows. */
export function buildScheduledReminders(
  planned: readonly PlannedReminder[],
  t: Translator,
): ScheduledReminder[] {
  return planned.map((r) => ({
    id: r.id,
    at: epochMsOfCivilMinute(r.fireMinute),
    title: t.t('reminders.notifTitle'),
    body: t.t('reminders.notifBody', {
      inst: r.institutionName || t.t('reminders.unknownInst'),
      start: r.start,
      end: r.end,
    }),
  }));
}

/** A failed sync keeps the last list and retries after this delay. */
export const REMINDER_SYNC_RETRY_MS = 15_000;

/**
 * Native Android stores a wider reserve than the web UI shows. The system arms the nearest 48
 * reminders inside 30 days and refills the window from this reserve when an alarm fires or the
 * device reboots, so the schedule keeps working with the app closed for longer than 30 days.
 */
export const NATIVE_REMINDER_HORIZON_DAYS = 365;
export const NATIVE_REMINDER_MAX = 500;

function syncKey(owner: string, reminders: readonly ScheduledReminder[]): string {
  return `${owner}\u0000${reminders.map((r) => `${r.id}@${r.at}:${r.title}:${r.body}`).join('|')}`;
}

/**
 * Keeps the platform equal to `reminders`. Until `ready` is true nothing is written, so
 * opening the app never clears the armed alarms before the permission and the guardias load.
 * When `scope` (the open account's store) changes, every pending reminder is dropped before
 * the browser paints, so a reminder from the previous account can never fire after a sign-out
 * or an account switch. A failed write is retried.
 */
export function useReminderSync(
  platform: ReminderPlatform,
  scope: unknown,
  reminders: readonly ScheduledReminder[],
  ready = true,
  owner = '',
): void {
  const lastSentKey = useRef<string | null>(null);
  const inFlightKey = useRef<string | null>(null);
  const lastScope = useRef<unknown>(scope);
  const [attempt, setAttempt] = useState(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);

  const scheduleRetry = useCallback(() => {
    if (retryTimer.current !== null) return;
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      if (mounted.current) setAttempt((n) => n + 1);
    }, REMINDER_SYNC_RETRY_MS);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (retryTimer.current !== null) {
        clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (lastScope.current === scope) return;
    lastScope.current = scope;
    lastSentKey.current = null;
    const key = syncKey(owner, []);
    inFlightKey.current = key;
    void platform.sync([], { owner }).then(
      () => {
        if (inFlightKey.current === key) {
          inFlightKey.current = null;
          lastSentKey.current = key;
        }
      },
      () => {
        if (inFlightKey.current === key) inFlightKey.current = null;
        scheduleRetry();
      },
    );
  }, [platform, scope, owner, scheduleRetry]);

  useEffect(() => {
    if (!ready) return;
    const key = syncKey(owner, reminders);
    if (key === lastSentKey.current || key === inFlightKey.current) return;
    inFlightKey.current = key;
    void platform.sync(reminders, { owner }).then(
      () => {
        if (inFlightKey.current === key) {
          inFlightKey.current = null;
          lastSentKey.current = key;
        }
      },
      () => {
        if (inFlightKey.current === key) inFlightKey.current = null;
        scheduleRetry();
      },
    );
  }, [platform, scope, reminders, ready, owner, attempt, scheduleRetry]);
}

/**
 * V11-1: keeps the platform's pending reminders equal to the current plan. Mounted once
 * inside SunProvider; editing, moving or deleting a guardia changes the plan, and the
 * next render re-syncs, so the reminder moves with the guardia.
 */
export function ReminderScheduler({
  platform = getReminderPlatform(),
}: {
  platform?: ReminderPlatform;
}) {
  const { state, store } = useSun();
  const { t, prefs, guardias, institutions } = state;
  const [permission, , permissionLoaded] = useReminderPermission(platform);
  const nowMinute = useNowMinute();
  const { reminderQuietEnabled, reminderQuietStart, reminderQuietEnd } = prefs;
  const enabled = prefs.reminderBefore2h && permission === 'granted';
  const native = platform.native === true;

  const reminders = useMemo(() => {
    if (!enabled) return [];
    const plan = planReminders({
      guardias,
      institutions,
      nowMinute,
      quiet: quietHoursOf(reminderQuietEnabled, reminderQuietStart, reminderQuietEnd),
      ...(native
        ? { horizonDays: NATIVE_REMINDER_HORIZON_DAYS, max: NATIVE_REMINDER_MAX, includeDue: true }
        : {}),
    });
    return buildScheduledReminders(plan.scheduled, t);
  }, [
    enabled,
    native,
    guardias,
    institutions,
    nowMinute,
    reminderQuietEnabled,
    reminderQuietStart,
    reminderQuietEnd,
    t,
  ]);

  useReminderSync(
    platform,
    store,
    reminders,
    permissionLoaded && state.ready,
    store.db.accountId ?? 'local',
  );

  return null;
}
