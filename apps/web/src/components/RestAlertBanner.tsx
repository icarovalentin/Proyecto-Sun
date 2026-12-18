import type { IsoDate, RestAlertStreak } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolIcon } from './Overlays';

export function RestAlertBanner({
  t,
  streaks,
  onViewDay,
}: {
  t: Translator;
  streaks: readonly RestAlertStreak[];
  onViewDay?: (date: IsoDate) => void;
}) {
  const [first, ...others] = streaks;
  if (!first) return null;
  const streak = others.reduce(
    (longest, candidate) => (candidate.count > longest.count ? candidate : longest),
    first,
  );
  const { startDate, endDate, severity, totalHours, count } = streak;
  const sameMonth = startDate.slice(0, 7) === endDate.slice(0, 7);
  const formatDate = (date: IsoDate) =>
    t.date(date, {
      day: 'numeric',
      month: 'short',
      ...(startDate.slice(0, 4) !== endDate.slice(0, 4) && { year: 'numeric' }),
    });
  const range =
    startDate === endDate
      ? formatDate(startDate)
      : t.t('rest.range', {
          start: sameMonth ? Number(startDate.slice(-2)) : formatDate(startDate),
          end: formatDate(endDate),
        });
  const hours = new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 }).format(totalHours);

  return (
    <section className="sol-rest-alert">
      <span
        className={severity === 'high' ? 'sol-rest-alert-icon is-high' : 'sol-rest-alert-icon'}
        aria-hidden="true"
      >
        {severity === 'high' ? count : <SolIcon name="alert" size={18} />}
      </span>
      <div
        className="sol-rest-alert-copy"
        role={onViewDay ? 'status' : 'alert'}
        aria-live={onViewDay ? 'polite' : undefined}
      >
        <strong>{t.t(severity === 'high' ? 'rest.alertTitleHigh' : 'rest.alertTitle')}</strong>
        <span>{t.t(onViewDay ? 'rest.calBody' : 'rest.regBody', { count, hours, range })}</span>
        {others.length > 0 && <span>{t.t('rest.moreStreaks', { count: others.length })}</span>}
      </div>
      {onViewDay && (
        <button type="button" onClick={() => onViewDay(startDate)}>
          {t.t('rest.viewDay')}
        </button>
      )}
    </section>
  );
}
