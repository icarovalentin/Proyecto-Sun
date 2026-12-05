import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Translator } from '@sun/i18n';
import type { Period } from '@sun/core';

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
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!/^\d{1,4}$/.test(draftYear) || Number(draftYear) < 1) return;
                const selected = `${draftYear.padStart(4, '0')}-${draft.slice(5, 7)}` as Period;
                close();
                if (selected !== period) onSelect(selected);
              }}
            >
              <h2 id="sol-month-dialog-title">{t.t('cal.chooseMonth')}</h2>
              <label htmlFor="sol-month-input">{t.t('cal.monthNumber')}</label>
              <select
                id="sol-month-input"
                value={draft.slice(5, 7)}
                onChange={(e) => setDraft(`${draft.slice(0, 4)}-${e.target.value}`)}
              >
                {Array.from({ length: 12 }, (_, index) => {
                  const value = String(index + 1).padStart(2, '0');
                  return (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  );
                })}
              </select>
              <label htmlFor="sol-year-input">{t.t('cal.yearNumber')}</label>
              <input
                id="sol-year-input"
                type="number"
                min="1"
                max="9999"
                required
                value={draftYear}
                onChange={(e) => setDraftYear(e.target.value)}
              />
              <div>
                <button type="button" onClick={close}>
                  {t.t('common.cancel')}
                </button>
                <button type="submit">{t.t('cal.applyMonth')}</button>
              </div>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}
