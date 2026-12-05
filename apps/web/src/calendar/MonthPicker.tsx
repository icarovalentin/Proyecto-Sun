import type { Translator } from '@sun/i18n';
import type { Period } from '@sun/core';
import { nextPeriod, prevPeriod } from './calendarModel';

/** The displayed month is also a native, keyboard- and screen-reader-operable selector. */
export function MonthPicker({
  month,
  year,
  t,
  period,
  previous,
  next,
}: {
  month: string;
  year: string;
  t: Translator;
  period: Period;
  previous: () => void;
  next: () => void;
}) {
  return (
    <>
      <span className="sol-visually-hidden" role="status" aria-atomic="true">
        {month} {year}
      </span>
      <select
        className="sol-cal-month-picker"
        aria-label={`${month} ${year} · ${t.t('cal.chooseMonth')}`}
        value={period}
        onChange={(event) => {
          if (event.target.value === prevPeriod(period)) previous();
          if (event.target.value === nextPeriod(period)) next();
        }}
      >
        <option value={prevPeriod(period)}>{t.t('cal.prevMonth')}</option>
        <option value={period}>{month}</option>
        <option value={nextPeriod(period)}>{t.t('cal.nextMonth')}</option>
      </select>
    </>
  );
}
