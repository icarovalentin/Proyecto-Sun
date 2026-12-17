import type { Translator } from '@sun/i18n';
import { compactMoney } from '../ui/names';
import { PATH, Svg, eyebrow } from '../ui/sol';
import type { ResumenSnapshot } from './resumenModel';

export function ResumenStatisticsCard({
  t,
  snap,
  desktop = false,
}: {
  t: Translator;
  snap: ResumenSnapshot;
  desktop?: boolean;
}) {
  const { nocturnaPct, nocturnaCount, topInstitution, holidayGuardias } = snap.statistics;
  const holiday = snap.byDayType.find((item) => item.tipoDia === 'feriado');
  const top = snap.byInstitution.find(
    (item) => item.institutionId === topInstitution?.institutionId,
  );
  const number = new Intl.NumberFormat(t.locale);
  const percent = new Intl.NumberFormat(t.locale, { style: 'percent' });
  const empty = t.t('res.statsEmpty');
  const title = t.t('res.statsTitle');
  const nightDetails = nocturnaCount
    ? t.t('res.statsNightSub', { count: nocturnaCount, hours: number.format(snap.nightHours) })
    : snap.guardiasCount
      ? t.t('res.statsNightEmpty')
      : empty;
  const holidayDetails =
    holidayGuardias && holiday
      ? t.t('res.statsHolidaySub', {
          amount: compactMoney(t, holiday.amount),
          hours: number.format(holiday.hours),
        })
      : snap.guardiasCount
        ? t.t('res.statsHolidayEmpty')
        : empty;

  return (
    <section
      className={desktop ? 'sol-res-stats sol-res-stats-desktop' : 'sol-res-stats'}
      aria-label={title}
    >
      <h2 style={{ ...eyebrow, margin: 0 }}>{title}</h2>
      <dl className="sol-res-stats-grid">
        <div className="sol-res-stats-item">
          <dt>
            <Svg size={14} sw={2.2}>
              {PATH.moon}
            </Svg>
            {t.t('res.statsNightLabel')}
          </dt>
          <dd className="sol-res-stats-value">{percent.format(nocturnaPct / 100)}</dd>
          <dd>{nightDetails}</dd>
        </div>
        <div className="sol-res-stats-item">
          <dt>
            <Svg size={14} sw={2.2} style={{ color: 'var(--sol-ink-badge)' }}>
              {PATH.sun}
            </Svg>
            {t.t('res.statsHolidayLabel')}
          </dt>
          <dd className="sol-res-stats-value">{number.format(holidayGuardias)}</dd>
          <dd>{holidayDetails}</dd>
        </div>
        <div className="sol-res-stats-item sol-res-stats-top">
          <dt>
            <span
              aria-hidden="true"
              className="sol-res-stats-dot"
              style={{ backgroundColor: top?.color }}
            />
            {t.t('res.statsTopInstLabel')}
          </dt>
          <dd className="sol-res-stats-value sol-res-stats-name">{topInstitution?.name ?? '—'}</dd>
          <dd>
            {topInstitution
              ? t.t('res.statsTopInstSub', {
                  amount: compactMoney(t, topInstitution.amount),
                  count: topInstitution.count,
                })
              : empty}
          </dd>
          {topInstitution && (
            <dd className="sol-res-stats-share">
              {t.t('res.statsTopShare', {
                pct: percent.format(topInstitution.count / snap.guardiasCount),
              })}
            </dd>
          )}
        </div>
      </dl>
    </section>
  );
}
