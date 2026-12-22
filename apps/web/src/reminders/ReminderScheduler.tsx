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
): [ReminderPermission, () => void] {
  const [permission, setPermission] = useState<ReminderPermission>('default');
  const refresh = useCallback(() => {
    void platform.permission().then(setPermission);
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
  return [permission, refresh];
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

/**
 * Keeps the platform equal to `reminders`. When `scope` (the open account's store) changes,
 * every pending reminder is dropped before the browser paints, so a reminder from the
 * previous account can never fire after a sign-out or an account switch.
 */
export function useReminderSync(
  platform: ReminderPlatform,
  scope: unknown,
  reminders: readonly ScheduledReminder[],
): void {
  const lastKey = useRef<string | null>(null);
  const lastScope = useRef<unknown>(scope);
  useLayoutEffect(() => {
    if (lastScope.current === scope) return;
    lastScope.current = scope;
    lastKey.current = '';
    void platform.sync([]);
  }, [platform, scope]);
  useEffect(() => {
    const key = reminders.map((r) => `${r.id}@${r.at}:${r.body}`).join('|');
    if (key === lastKey.current) return;
    lastKey.current = key;
    void platform.sync(reminders);
  }, [platform, scope, reminders]);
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
  const [permission] = useReminderPermission(platform);
  const nowMinute = useNowMinute();
  const { reminderQuietEnabled, reminderQuietStart, reminderQuietEnd } = prefs;
  const enabled = prefs.reminderBefore2h && permission === 'granted';

  const reminders = useMemo(() => {
    if (!enabled) return [];
    const plan = planReminders({
      guardias,
      institutions,
      nowMinute,
      quiet: quietHoursOf(reminderQuietEnabled, reminderQuietStart, reminderQuietEnd),
    });
    return buildScheduledReminders(plan.scheduled, t);
  }, [
    enabled,
    guardias,
    institutions,
    nowMinute,
    reminderQuietEnabled,
    reminderQuietStart,
    reminderQuietEnd,
    t,
  ]);

  useReminderSync(platform, store, reminders);

  return null;
}
