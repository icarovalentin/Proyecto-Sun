import { useId } from 'react';
import type { IsoDate } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolBtn, SolIcon, SolSheet, sheetDragLabels } from '../components/Overlays';
import { DISPLAY } from '../ui/sol';

const RECURRENCE_FREQUENCIES = [
  ['weekly', 'reg.repeatFreqWeekly'],
  ['biweekly', 'reg.repeatFreqBiweekly'],
  ['custom_weeks', 'reg.repeatFreqCustom'],
  ['monthly', 'reg.repeatFreqMonthly'],
] as const;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;

export interface RecurrenceDraft {
  frequency: (typeof RECURRENCE_FREQUENCIES)[number][0];
  intervalWeeks: number;
  weekdays: number[];
  endMode: 'count' | 'until';
  count: number;
  until: IsoDate;
}

const weekdayReference = (index: number) => `2026-12-${14 + index}`;

export function recurrenceSummary(t: Translator, draft: RecurrenceDraft, count: number): string {
  const key = RECURRENCE_FREQUENCIES.find(([frequency]) => frequency === draft.frequency)?.[1];
  const frequency =
    draft.frequency === 'custom_weeks'
      ? t.t('reg.repeatEveryWeeks', { count: draft.intervalWeeks })
      : t.t(key ?? 'reg.repeatFreqWeekly');
  const weekdays = WEEKDAYS.flatMap((day, index) =>
    draft.weekdays.includes(day) ? [t.date(weekdayReference(index), { weekday: 'long' })] : [],
  );
  return t.t('reg.repeatSummary', {
    frequency:
      draft.frequency === 'monthly'
        ? frequency
        : `${frequency} · ${new Intl.ListFormat(t.locale).format(weekdays)}`,
    count,
  });
}

interface RecurrenceSheetProps {
  t: Translator;
  startDate: IsoDate;
  shift: string;
  draft: RecurrenceDraft;
  onChange: (draft: RecurrenceDraft) => void;
  onClose: () => void;
  onApply: () => void;
  onClear?: () => void;
  preview: {
    entries: readonly {
      date: IsoDate;
      occupied: boolean;
      locked: boolean;
      holiday: boolean;
      sameDay?: boolean;
      /** Taken at another institution: applied, and warned about before saving. */
      clash?: boolean;
    }[];
    applicableCount: number;
    limitReached?: boolean;
  };
}

export function RecurrenceSheet({
  t,
  startDate,
  shift,
  draft,
  onChange,
  onClose,
  onApply,
  onClear,
  preview,
}: RecurrenceSheetProps) {
  const id = useId();
  const occupied = preview.entries.filter((entry) => entry.occupied && !entry.locked).length;
  const clashing = preview.entries.filter(
    (entry) => entry.clash && !entry.occupied && !entry.locked,
  ).length;
  const locked = preview.entries.filter((entry) => entry.locked).length;
  const title = t.t('reg.repeatTitle');
  const update = (change: Partial<RecurrenceDraft>) => onChange({ ...draft, ...change });

  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      manageFocus
      label={title}
      onClose={onClose}
      className="sol-recurrence-sheet"
    >
      <header className="sol-recurrence-heading">
        <div className="sol-recurrence-title">
          <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 24 }}>{title}</h2>
          <button type="button" aria-label={t.t('nav.close')} onClick={onClose}>
            <SolIcon name="close" size={18} />
          </button>
        </div>
        <p>
          {t.t('reg.repeatFrom', {
            date: t.date(startDate, { weekday: 'short', day: 'numeric', month: 'short' }),
            shift,
          })}
        </p>
      </header>

      <fieldset className="sol-recurrence-group">
        <legend>{t.t('reg.repeatFreqLabel')}</legend>
        <div className="sol-recurrence-options">
          {RECURRENCE_FREQUENCIES.map(([frequency, key]) => (
            <label className="sol-recurrence-option" key={frequency}>
              <input
                type="radio"
                name={`${id}-frequency`}
                checked={draft.frequency === frequency}
                onChange={() => update({ frequency })}
              />
              <span>{t.t(key)}</span>
            </label>
          ))}
        </div>
        {draft.frequency === 'custom_weeks' && (
          <label className="sol-recurrence-input">
            {t.t('reg.repeatWeeksLabel')}
            <select
              value={draft.intervalWeeks}
              onChange={(event) => update({ intervalWeeks: Number(event.currentTarget.value) })}
            >
              {[2, 3, 4, 5, 6, 7, 8].map((count) => (
                <option key={count} value={count}>
                  {t.t('reg.repeatEveryWeeks', { count })}
                </option>
              ))}
            </select>
          </label>
        )}
      </fieldset>

      {draft.frequency === 'monthly' ? (
        <p>{t.t('reg.repeatMonthlyHint', { day: Number(startDate.slice(-2)) })}</p>
      ) : (
        <fieldset className="sol-recurrence-group">
          <legend>{t.t('reg.repeatWeekdaysLabel')}</legend>
          <div className="sol-recurrence-days">
            {WEEKDAYS.map((day, index) => {
              const date = weekdayReference(index);
              const pressed = draft.weekdays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-label={t.date(date, { weekday: 'long' })}
                  aria-pressed={pressed}
                  disabled={pressed && draft.weekdays.length === 1}
                  onClick={() =>
                    update({
                      weekdays: pressed
                        ? draft.weekdays.filter((value) => value !== day)
                        : [...draft.weekdays, day],
                    })
                  }
                >
                  {t.date(date, { weekday: 'short' }).replace(/\.$/, '')}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <fieldset className="sol-recurrence-group">
        <legend>{t.t('reg.repeatEndLabel')}</legend>
        <div className="sol-recurrence-options">
          {(['count', 'until'] as const).map((endMode) => (
            <label className="sol-recurrence-option" key={endMode}>
              <input
                type="radio"
                name={`${id}-end`}
                checked={draft.endMode === endMode}
                onChange={() => update({ endMode })}
              />
              <span>{t.t(endMode === 'count' ? 'reg.repeatEndCount' : 'reg.repeatEndUntil')}</span>
            </label>
          ))}
        </div>
        {draft.endMode === 'count' ? (
          <div className="sol-recurrence-options">
            {[4, 8, 12].map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={draft.count === count}
                onClick={() => update({ count })}
              >
                {count}
              </button>
            ))}
            <label className="sol-recurrence-input">
              {t.t('reg.repeatCountLabel')}
              <select
                value={draft.count}
                onChange={(event) => update({ count: Number(event.currentTarget.value) })}
              >
                {Array.from({ length: 51 }, (_, index) => index + 2).map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <label className="sol-recurrence-input">
            {t.t('reg.repeatEndUntil')}
            <input
              type="date"
              min={startDate}
              value={draft.until}
              onChange={(event) => update({ until: event.currentTarget.value })}
            />
          </label>
        )}
      </fieldset>

      <section className="sol-recurrence-preview" aria-labelledby={`${id}-preview`}>
        <h3 id={`${id}-preview`} aria-live="polite">
          {t.t('reg.repeatPreviewLabel', { count: preview.entries.length })}
        </h3>
        {occupied > 0 && (
          <p className="sol-recurrence-bad" role="status">
            {t.t('reg.repeatOverlapWarn', { count: occupied })}
          </p>
        )}
        {clashing > 0 && (
          <p className="sol-recurrence-bad" role="status">
            {t.t('reg.repeatClashWarn', { count: clashing })}
          </p>
        )}
        {locked > 0 && (
          <p className="sol-recurrence-locked" role="status">
            {t.t('reg.repeatLockedWarn', { count: locked })}
          </p>
        )}
        {preview.entries.some((entry) => entry.sameDay && !entry.occupied && !entry.locked) && (
          <p role="status">{t.t('reg.repeatSameDayNote')}</p>
        )}
        {preview.limitReached && <p role="status">{t.t('reg.repeatLimit')}</p>}
        {preview.entries.length > 0 && (
          <ul>
            {preview.entries.map(({ date, occupied, locked, holiday, clash }) => (
              <li key={date}>
                <time dateTime={date}>
                  {t.date(date, { weekday: 'short', day: 'numeric', month: 'short' })}
                </time>
                {holiday && (
                  <span className="sol-recurrence-holiday">{t.t('reg.repeatChipHoliday')}</span>
                )}
                {locked && (
                  <span className="sol-recurrence-locked">{t.t('reg.repeatChipLocked')}</span>
                )}
                {occupied && !locked && (
                  <span className="sol-recurrence-bad">{t.t('reg.repeatChipOccupied')}</span>
                )}
                {clash && !occupied && !locked && (
                  <span className="sol-recurrence-bad">{t.t('reg.repeatChipClash')}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {preview.applicableCount === 0 && <p role="alert">{t.t('reg.repeatNoDates')}</p>}
      </section>

      <SolBtn kind="ink" h={52} disabled={preview.applicableCount === 0} onClick={onApply}>
        {t.t('reg.repeatApply', { count: preview.applicableCount })}
      </SolBtn>
      {onClear && (
        <SolBtn kind="ghost" onClick={onClear}>
          {t.t('reg.repeatClear')}
        </SolBtn>
      )}
    </SolSheet>
  );
}
