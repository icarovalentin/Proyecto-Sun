import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  dateOfMinute,
  fromMinutes,
  isHHMM,
  planReminders,
  type HHMM,
  type PlannedReminder,
  type QuietHours,
} from '@sun/core';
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

const MINUTES_PER_DAY = 1440;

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
 * V11-1: keeps the platform's pending reminders equal to the current plan. Mounted once
 * inside SunProvider; editing, moving or deleting a guardia changes the plan, and the
 * next render re-syncs, so the reminder moves with the guardia.
 */
export function ReminderScheduler({
  platform = getReminderPlatform(),
}: {
  platform?: ReminderPlatform;
}) {
  const { state } = useSun();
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

  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    const key = reminders.map((r) => `${r.id}@${r.at}:${r.body}`).join('|');
    if (key === lastKey.current) return;
    lastKey.current = key;
    void platform.sync(reminders);
  }, [platform, reminders]);

  return null;
}

function whenLabel(t: Translator, minute: number): string {
  const date = dateOfMinute(minute);
  const time = fromMinutes(((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY);
  const day = t.date(date, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
  return `${day}, ${time}`;
}

const subText: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--muted)' };

function Switch({
  on,
  label,
  describedBy,
  onToggle,
}: {
  on: boolean;
  label: string;
  describedBy?: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-describedby={describedBy}
      onClick={onToggle}
      className="sol-switch"
    >
      <span className="sol-switch-knob" aria-hidden="true" />
    </button>
  );
}

/**
 * The AVISOS controls (V11-1): the guardia reminder with its details (reschedule note,
 * optional quiet hours, permission state and the next reminder) and the overdue-batch
 * alert. Used in Ajustes (inside its group) and in the desktop Perfil card.
 */
export function ReminderSwitches({
  platform = getReminderPlatform(),
  inset = 14,
}: {
  platform?: ReminderPlatform;
  /** Horizontal padding of each row (Ajustes 14, desktop card 0). */
  inset?: number;
}) {
  const { store, state } = useSun();
  const { t, prefs, guardias, institutions } = state;
  const [permission, refresh] = useReminderPermission(platform);
  const nowMinute = useNowMinute();
  const { reminderQuietEnabled, reminderQuietStart, reminderQuietEnd } = prefs;
  const plan = useMemo(
    () =>
      planReminders({
        guardias,
        institutions,
        nowMinute,
        quiet: quietHoursOf(reminderQuietEnabled, reminderQuietStart, reminderQuietEnd),
      }),
    [guardias, institutions, nowMinute, reminderQuietEnabled, reminderQuietStart, reminderQuietEnd],
  );
  const uid = useId();
  const ids = { shift: `${uid}-shift`, quiet: `${uid}-quiet`, due: `${uid}-due` };

  const line = '1px solid var(--line-soft)';
  const row: CSSProperties = {
    minHeight: 63,
    padding: `0px ${inset}px`,
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    borderBottom: line,
  };
  const body: CSSProperties = { flex: '1 1 0%', display: 'flex', flexDirection: 'column' };

  const askPermission = () => {
    void platform.request().then(() => refresh());
  };

  const toggleReminder = () => {
    const next = !prefs.reminderBefore2h;
    void store.savePrefs({ reminderBefore2h: next });
    if (next && permission === 'default') askPermission();
  };

  const saveQuiet = (key: 'reminderQuietStart' | 'reminderQuietEnd', value: string) => {
    if (isHHMM(value)) void store.savePrefs({ [key]: value as HHMM });
  };

  const timeInput: CSSProperties = {
    height: 40,
    borderRadius: 14,
    border: '1.5px solid var(--line)',
    background: 'var(--soft)',
    color: 'var(--ink)',
    padding: '0px 10px',
    font: '700 14px Manrope, sans-serif',
    minWidth: 0,
  };

  const next = plan.next;
  const status = (() => {
    const box: CSSProperties = {
      borderRadius: 16,
      padding: '10px 12px',
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 1.45,
      display: 'flex',
      flexDirection: 'column',
      gap: 8,
    };
    if (permission === 'unsupported') {
      return (
        <div style={{ ...box, background: 'var(--soft)', color: 'var(--muted)' }}>
          {t.t('reminders.permUnsupported')}
        </div>
      );
    }
    if (permission === 'denied') {
      return (
        <div style={{ ...box, background: 'var(--warn-bg)', color: 'var(--warn-ink)' }}>
          {t.t('reminders.permDenied')}
        </div>
      );
    }
    if (permission === 'default') {
      return (
        <div style={{ ...box, background: 'var(--soft)', color: 'var(--ink)' }}>
          <span>{t.t('reminders.permDefaultTitle')}</span>
          <button
            type="button"
            onClick={askPermission}
            style={{
              alignSelf: 'flex-start',
              height: 36,
              padding: '0px 14px',
              borderRadius: 18,
              border: 'none',
              background: 'var(--ink)',
              color: 'var(--bg)',
              font: '800 13px Manrope, sans-serif',
              cursor: 'pointer',
            }}
          >
            {t.t('reminders.permDefaultCta')}
          </button>
        </div>
      );
    }
    return (
      <div style={{ ...box, background: 'var(--ok-bg)', color: 'var(--ok-ink)' }}>
        <span>
          {next
            ? t.t('reminders.nextScheduled', {
                when: whenLabel(t, next.fireMinute),
                inst: next.institutionName || t.t('reminders.unknownInst'),
                start: next.start,
              })
            : t.t('reminders.noneScheduled')}
        </span>
        {next?.quiet && <span>{t.t('reminders.quietSkippedNote')}</span>}
      </div>
    );
  })();

  return (
    <>
      <div style={row}>
        <span style={body}>
          <b style={{ fontSize: 14.5 }}>{t.t('ajustes.remShift')}</b>
          <span id={ids.shift} style={subText}>
            {t.t('ajustes.remShiftSub')}
          </span>
        </span>
        <Switch
          on={prefs.reminderBefore2h}
          label={t.t('ajustes.remShift')}
          describedBy={ids.shift}
          onToggle={toggleReminder}
        />
      </div>

      {prefs.reminderBefore2h && (
        <div
          style={{
            padding: `10px ${inset}px 14px`,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            borderBottom: line,
          }}
        >
          <span style={subText}>{t.t('reminders.rescheduleHint')}</span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48 }}>
            <span style={body}>
              <b style={{ fontSize: 14 }}>{t.t('reminders.quietTitle')}</b>
              <span id={ids.quiet} style={subText}>
                {t.t('reminders.quietSub')}
              </span>
            </span>
            <Switch
              on={prefs.reminderQuietEnabled}
              label={t.t('reminders.quietTitle')}
              describedBy={ids.quiet}
              onToggle={() =>
                void store.savePrefs({ reminderQuietEnabled: !prefs.reminderQuietEnabled })
              }
            />
          </div>

          {prefs.reminderQuietEnabled && (
            <div
              role="group"
              aria-label={t.t('reminders.quietRangeLabel')}
              style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, ...subText }}>
                {t.t('reminders.quietFrom')}
                <input
                  type="time"
                  value={prefs.reminderQuietStart}
                  onChange={(e) => saveQuiet('reminderQuietStart', e.target.value)}
                  style={timeInput}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, ...subText }}>
                {t.t('reminders.quietTo')}
                <input
                  type="time"
                  value={prefs.reminderQuietEnd}
                  onChange={(e) => saveQuiet('reminderQuietEnd', e.target.value)}
                  style={timeInput}
                />
              </label>
            </div>
          )}

          <div role="status" aria-live="polite">
            {status}
          </div>
        </div>
      )}

      <div style={{ ...row, borderBottom: 'none' }}>
        <span style={body}>
          <b style={{ fontSize: 14.5 }}>{t.t('ajustes.remDue')}</b>
          <span id={ids.due} style={subText}>
            {t.t('ajustes.remDueSub')}
          </span>
        </span>
        <Switch
          on={prefs.reminderOverdue}
          label={t.t('ajustes.remDue')}
          describedBy={ids.due}
          onToggle={() => void store.savePrefs({ reminderOverdue: !prefs.reminderOverdue })}
        />
      </div>
    </>
  );
}
