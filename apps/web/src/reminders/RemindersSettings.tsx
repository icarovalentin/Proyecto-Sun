import { useId, useMemo, type CSSProperties } from 'react';
import { dateOfMinute, fromMinutes, isHHMM, planReminders, type HHMM } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { useSun } from '../data/SunContext';
import { getReminderPlatform, type ReminderPlatform } from './platform';
import { quietHoursOf, useNowMinute, useReminderPermission } from './ReminderScheduler';

const MINUTES_PER_DAY = 1440;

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
    void platform.request().then(
      () => refresh(),
      () => refresh(),
    );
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
  // The app is not a browser: on Android the settings live in the system, not behind a lock icon.
  const suffix = platform.native ? 'Android' : '';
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
          {t.t(`reminders.permUnsupported${suffix}`)}
        </div>
      );
    }
    if (permission === 'denied') {
      return (
        <div style={{ ...box, background: 'var(--warn-bg)', color: 'var(--warn-ink)' }}>
          {t.t(`reminders.permDenied${suffix}`)}
        </div>
      );
    }
    if (permission === 'default') {
      return (
        <div style={{ ...box, background: 'var(--soft)', color: 'var(--ink)' }}>
          <span>{t.t(`reminders.permDefaultTitle${suffix}`)}</span>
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
          <div role="status" aria-live="polite">
            {status}
          </div>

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
