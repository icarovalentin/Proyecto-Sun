import { useEffect, useRef, useState } from 'react';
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
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialogRef.current?.showModal();
  }, [open]);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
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
                if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(draft) || draft.startsWith('0000')) return;
                close();
                if (draft !== period) onSelect(draft as Period);
              }}
            >
              <h2 id="sol-month-dialog-title">{t.t('cal.chooseMonth')}</h2>
              <label htmlFor="sol-month-input">{t.t('cal.monthYear')}</label>
              <input
                id="sol-month-input"
                type="month"
                min="0001-01"
                max="9999-12"
                required
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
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
