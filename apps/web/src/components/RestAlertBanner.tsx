import type { IsoDate, RestAlertStreak } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolIcon } from './Overlays';

/** "del 14 al 16 dic", and the hours, for any warning about shifts without rest. */
export function restAlertText(
  t: Translator,
  { startDate, endDate, totalHours }: Pick<RestAlertStreak, 'startDate' | 'endDate' | 'totalHours'>,
): { range: string; hours: string } {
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
  return { range, hours };
}

/** The warning while a guardia is being registered. Saved ones are told by the bell. */
export function RestAlertBanner({
  t,
  streaks,
}: {
  t: Translator;
  streaks: readonly RestAlertStreak[];
}) {
  const [first, ...others] = streaks;
  if (!first) return null;
  const streak = others.reduce(
    (longest, candidate) => (candidate.count > longest.count ? candidate : longest),
    first,
  );
  const { severity, count } = streak;
  const { range, hours } = restAlertText(t, streak);

  return (
    <section className="sol-rest-alert">
      <span
        className={severity === 'high' ? 'sol-rest-alert-icon is-high' : 'sol-rest-alert-icon'}
        aria-hidden="true"
      >
        {severity === 'high' ? count : <SolIcon name="alert" size={18} />}
      </span>
      <div className="sol-rest-alert-copy" role="alert">
        <strong>{t.t(severity === 'high' ? 'rest.alertTitleHigh' : 'rest.alertTitle')}</strong>
        <span>{t.t('rest.regBody', { count, hours, range })}</span>
        {others.length > 0 && <span>{t.t('rest.moreStreaks', { count: others.length })}</span>}
      </div>
    </section>
  );
}
