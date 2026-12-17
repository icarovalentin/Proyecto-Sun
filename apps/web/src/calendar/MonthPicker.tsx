import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Translator } from '@sun/i18n';
import type { Period } from '@sun/core';
import { IconChevronLeft, IconChevronRight } from '../components/Icons';

const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));

function monthName(t: Translator, year: string, month: string, style: 'short' | 'long'): string {
  const safeYear = /^\d{1,4}$/.test(year) && Number(year) > 0 ? year.padStart(4, '0') : '2026';
  const name = t.date(`${safeYear}-${month}-01`, { month: style }).replace(/\./g, '');
  return name.charAt(0).toLocaleUpperCase() + name.slice(1);
}

/**
 * Month and year chooser for the calendar title, built only from Solsticio pieces: a bottom
 * sheet on the phone (refs 24/27), a centred dialog card on the desktop, month tiles like the
 * filter chips (selected = ink, current month = 2 px ink border like "today"), the year between
 * the round soft arrows of the calendar title, and the ink CTA with a "Cancelar" link (ref 27).
 */
export function MonthPicker({
  month,
  year,
  t,
  period,
  onSelect,
}: {
  month: string;
  year: string;
  t: Translator;
  period: Period;
  onSelect: (period: Period) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string>(period);
  const [draftYear, setDraftYear] = useState<string>(period.slice(0, 4));
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const restoreFocusRef = useRef(false);
  useEffect(() => {
    if (open) dialogRef.current?.showModal();
  }, [open]);
  useLayoutEffect(() => {
    if (!open && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      buttonRef.current?.focus();
    }
  }, [open]);
  const close = () => {
    restoreFocusRef.current = true;
    setOpen(false);
  };
  const stepYear = (delta: number) => {
    const current = /^\d{1,4}$/.test(draftYear) ? Number(draftYear) : Number(period.slice(0, 4));
    const next = Math.min(9999, Math.max(1, current + delta));
    setDraftYear(String(next));
  };
  const draftMonth = draft.slice(5, 7);
  const currentMonth = period.slice(5, 7);
  const sameYear = draftYear.padStart(4, '0') === period.slice(0, 4);
  return (
    <>
      <span className="sol-visually-hidden" role="status" aria-atomic="true">
        {month} {year}
      </span>
      <button
        ref={buttonRef}
        type="button"
        className="sol-cal-month-picker"
        aria-label={`${month} ${year} · ${t.t('cal.chooseMonth')}`}
        onClick={() => {
          setDraft(period);
          setDraftYear(period.slice(0, 4));
          setOpen(true);
        }}
      >
        {month}
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialogRef}
            className="sol-month-dialog"
            aria-labelledby="sol-month-dialog-title"
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
            onClick={(e) => {
              // A tap on the dimmed backdrop (outside the sheet) closes it, like the other sheets.
              if (e.target !== e.currentTarget) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const inside =
                e.clientX >= rect.left &&
                e.clientX <= rect.right &&
                e.clientY >= rect.top &&
                e.clientY <= rect.bottom;
              if (!inside) close();
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!/^\d{1,4}$/.test(draftYear) || Number(draftYear) < 1) return;
                const selected = `${draftYear.padStart(4, '0')}-${draftMonth}` as Period;
                close();
                if (selected !== period) onSelect(selected);
              }}
            >
              <div className="sol-month-grip" aria-hidden="true" />
              <div className="sol-month-head">
                <span className="sol-month-eyebrow">{t.t('cal.monthYear')}</span>
                <h2 id="sol-month-dialog-title">{t.t('cal.chooseMonth')}</h2>
              </div>
              <div className="sol-month-year">
                <button
                  type="button"
                  className="sol-month-arrow"
                  aria-label={t.t('cal.prevYear')}
                  onClick={() => stepYear(-1)}
                >
                  <IconChevronLeft size={18} />
                </button>
                <input
                  id="sol-year-input"
                  className="sol-month-year-input"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  autoComplete="off"
                  required
                  aria-label={t.t('cal.yearNumber')}
                  value={draftYear}
                  onChange={(e) => setDraftYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
                <button
                  type="button"
                  className="sol-month-arrow"
                  aria-label={t.t('cal.nextYear')}
                  onClick={() => stepYear(1)}
                >
                  <IconChevronRight size={18} />
                </button>
              </div>
              <fieldset className="sol-month-grid">
                <legend className="sol-visually-hidden">{t.t('cal.monthLabel')}</legend>
                {MONTHS.map((value) => {
                  const current = sameYear && value === currentMonth;
                  return (
                    <button
                      key={value}
                      type="button"
                      className={`sol-month-tile${current ? ' is-current' : ''}`}
                      aria-pressed={value === draftMonth}
                      aria-label={monthName(t, draftYear, value, 'long')}
                      onClick={() => setDraft(`${draft.slice(0, 4)}-${value}`)}
                    >
                      {monthName(t, draftYear, value, 'short')}
                    </button>
                  );
                })}
              </fieldset>
              <div className="sol-month-actions">
                <button type="submit" className="sol-month-apply">
                  {t.t('cal.applyMonth')}
                </button>
                <button type="button" className="sol-month-cancel" onClick={close}>
                  {t.t('common.cancel')}
                </button>
              </div>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}
