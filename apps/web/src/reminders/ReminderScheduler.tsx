import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { planReminders, type IsoDate, type PlannedReminder } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { useSun } from '../data/SunContext';
import { calendarTeamShifts } from '../equipos/calendarTeamShifts';
import { useMyTeamShiftsState } from '../equipos/useMyTeamShifts';
import { civilMinuteNow, epochMsOfCivilMinute } from './clock';
import {
  getReminderPlatform,
  type ReminderPermission,
  type ReminderPlatform,
  type ScheduledReminder,
} from './platform';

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

/** "vie 18 dic" */
export function shortDay(t: Translator, date: IsoDate): string {
  return t.date(date, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[.,]/g, '');
}

/** Turns planned reminders into what the platform shows. */
export function buildScheduledReminders(
  planned: readonly PlannedReminder[],
  t: Translator,
): ScheduledReminder[] {
  return planned.map((r) => ({
    id: r.id,
    at: epochMsOfCivilMinute(r.fireMinute),
    // Android may deliver late, so the title says when it starts, never how long is left.
    title: t.t('reminders.notifTitle', { day: shortDay(t, r.date), start: r.start }),
    body: t.t('reminders.notifBody', {
      inst: r.institutionName || t.t('reminders.unknownInst'),
      start: r.start,
      end: r.end,
    }),
  }));
}

/** Every guardia that gets reminders: the person's own and the ones from their teams. */
export function useReminderAgenda() {
  const { guardias, institutions } = useSun().state;
  const { shifts, settled } = useMyTeamShiftsState();
  const agenda = useMemo(() => {
    const team = calendarTeamShifts(shifts).map((s) => ({
      ...s,
      institutionId: `team:${s.teamId}`,
    }));
    return {
      guardias: [...guardias, ...team],
      institutions: [
        ...institutions,
        ...team.map((s) => ({ id: s.institutionId, name: s.teamName })),
      ],
    };
  }, [guardias, institutions, shifts]);
  return { agenda, settled };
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
  const { t, prefs } = state;
  const { agenda, settled } = useReminderAgenda();
  const [permission, refreshPermission, permissionLoaded] = useReminderPermission(platform);
  const nowMinute = useNowMinute();
  const enabled = prefs.reminderBefore2h && permission === 'granted';
  const native = platform.native === true;

  const reminders = useMemo(() => {
    if (!enabled) return [];
    const plan = planReminders({
      ...agenda,
      nowMinute,
      ...(native
        ? { horizonDays: NATIVE_REMINDER_HORIZON_DAYS, max: NATIVE_REMINDER_MAX, includeDue: true }
        : {}),
    });
    return buildScheduledReminders(plan.scheduled, t);
  }, [enabled, native, agenda, nowMinute, t]);

  useReminderSync(
    platform,
    store,
    reminders,
    permissionLoaded && state.ready && settled,
    store.db.accountId ?? 'local',
  );

  // Reminders are on by default, so the Android app asks for the permission by itself, once,
  // when there is a first guardia to announce. Browsers only accept the question from a tap.
  const askOnce =
    native &&
    state.ready &&
    permissionLoaded &&
    permission === 'default' &&
    prefs.reminderBefore2h &&
    !prefs.reminderAsked &&
    planReminders({ ...agenda, nowMinute }).next !== null;
  useEffect(() => {
    if (!askOnce) return;
    void store
      .savePrefs({ reminderAsked: true })
      .then(() => platform.request())
      .then(refreshPermission, refreshPermission);
  }, [askOnce, store, platform, refreshPermission]);

  return null;
}
