import { useMemo, useState } from 'react';
import { capitalize } from '../calendar/calendarModel';
import { IconChevronDown, IconMoon, IconSun } from '../components/Icons';
import { useSun } from '../data/SunContext';
import { availablePeriods } from '../finanzas/finanzasModel';
import { availableYears, computeResumen, type ResumenScope } from '../resumen/resumenModel';

/**
 * Solsticio Resumen (AResumen.dc.html / 07-resumen.png).
 * Displays annual/period totals, 12-ray "Sol del año" radial chart,
 * 3 KPI cards (count, hours, day/night ratio), and institution revenue breakdown.
 */
export function ResumenScreen() {
  const { state } = useSun();
  const { t, today, institutions, guardias, batches } = state;

  const currentYear = today.slice(0, 4);
  const currentPeriod = today.slice(0, 7);

  const years = useMemo(() => availableYears(guardias, today), [guardias, today]);
  const periods = useMemo(
    () => availablePeriods(guardias, batches, currentPeriod),
    [guardias, batches, currentPeriod],
  );

  const [scope, setScope] = useState<ResumenScope>({ kind: 'year', year: currentYear });
  const [menuOpen, setMenuOpen] = useState(false);

  const snap = useMemo(
    () =>
      computeResumen({
        scope,
        guardias,
        batches,
        institutions,
        today,
        locale: t.locale,
      }),
    [scope, guardias, batches, institutions, today, t.locale],
  );

  const titleNode = (() => {
    if (scope.kind === 'year') return t.t('res.titleYear', { year: scope.year });
    if (scope.kind === 'month') {
      const m = capitalize(t.date(`${scope.period}-01`, { month: 'long' }));
      return `${m} ${scope.period.slice(0, 4)}`;
    }
    return t.t('nav.resumen');
  })();

  const scopeButtonLabel = (() => {
    if (scope.kind === 'year') {
      return years.length > 1 && scope.year !== currentYear ? scope.year : t.t('res.scopeYear');
    }
    if (scope.kind === 'month') {
      return capitalize(t.date(`${scope.period}-01`, { month: 'short' })).replace('.', '');
    }
    return t.t('res.scopeAll');
  })();

  const subtitleLabel = (() => {
    if (scope.kind === 'year') return t.t('res.generatedYear');
    if (scope.kind === 'month') {
      return t.t('res.generatedMonth', {
        month: capitalize(t.date(`${scope.period}-01`, { month: 'long' })).toLowerCase(),
      });
    }
    return t.t('res.generatedAll');
  })();

  const barDayWidth = snap.hoursWorked > 0 ? Math.min(92, Math.max(8, snap.dayPct)) : 50;

  return (
    <div className="sol-page sol-res-page">
      {/* Header (AResumen.dc.html lines 21-26) */}
      <header className="sol-res-header">
        <h1 className="sol-h1">{titleNode}</h1>
        <div className="sol-gf-period-wrap">
          <button
            type="button"
            className="sol-gf-period-btn"
            aria-haspopup="listbox"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <span>{scopeButtonLabel}</span>
            <IconChevronDown size={16} />
          </button>

          {menuOpen && (
            <div role="listbox" className="sol-gf-period-menu">
              {years.map((y) => {
                const selected = scope.kind === 'year' && scope.year === y;
                return (
                  <button
                    key={y}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`sol-gf-period-opt ${selected ? 'is-active' : ''}`}
                    onClick={() => {
                      setScope({ kind: 'year', year: y });
                      setMenuOpen(false);
                    }}
                  >
                    {t.t('res.scopeYear')} {y}
                  </button>
                );
              })}
              <button
                type="button"
                role="option"
                aria-selected={scope.kind === 'all'}
                className={`sol-gf-period-opt ${scope.kind === 'all' ? 'is-active' : ''}`}
                onClick={() => {
                  setScope({ kind: 'all' });
                  setMenuOpen(false);
                }}
              >
                {t.t('res.scopeAll')}
              </button>
              {periods.map((p) => {
                const selected = scope.kind === 'month' && scope.period === p;
                const label = capitalize(t.date(`${p}-01`, { month: 'long', year: 'numeric' }));
                return (
                  <button
                    key={p}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`sol-gf-period-opt ${selected ? 'is-active' : ''}`}
                    onClick={() => {
                      setScope({ kind: 'month', period: p });
                      setMenuOpen(false);
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* Big Year/Period Hero Totals (AResumen.dc.html lines 28-32) */}
      <section className="sol-res-hero">
        <span className="sol-res-eyebrow">{subtitleLabel}</span>
        <strong className="sol-res-total">{t.money(snap.generated)}</strong>
        <span className="sol-res-breakdown">
          {t.t('res.collectedCount', { amount: t.money(snap.collected) })} ·{' '}
          <span className="sol-res-pending">
            {t.t('res.pendingCount', { amount: t.money(snap.pending) })}
          </span>
        </span>
      </section>

      {/* Radial 12-Month "Sol del año" Figure (AResumen.dc.html lines 34-47) */}
      <figure role="img" aria-label={t.t('res.sunAriaLabel')} className="sol-res-sun">
        {snap.rays.map((r) => {
          const rayClasses = [
            'sol-res-ray-bar',
            r.isEmpty ? 'is-empty' : '',
            r.isProjected ? 'is-projected' : '',
            !r.isEmpty && !r.isProjected && r.pendingHeight > 0 ? 'has-pending' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const isMutedLabel = r.isProjected || r.isEmpty;

          return (
            <div
              key={r.period}
              className="sol-res-ray"
              style={{ transform: `rotate(${r.deg}deg)` }}
            >
              <div className={rayClasses} style={{ height: r.height }}>
                <div className="sol-res-ray-pend" style={{ height: r.pendingHeight }} />
                <div
                  className="sol-res-ray-fill"
                  style={{
                    background: r.isProjected || r.isEmpty ? 'transparent' : '#FF7A1A',
                  }}
                />
              </div>
              <span
                className={`sol-res-ray-label ${isMutedLabel ? 'is-muted' : ''}`}
                style={{
                  bottom: r.labelBottom,
                  transform: `rotate(${r.neg}deg)`,
                }}
              >
                {r.letter}
              </span>
            </div>
          );
        })}

        <div className="sol-res-sun-core" aria-hidden="true">
          <svg width="54" height="54" viewBox="0 0 30 30">
            <path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="#FF7A1A" />
          </svg>
        </div>
      </figure>

      {/* Sun Legend (AResumen.dc.html lines 49-53) */}
      <div className="sol-res-legend">
        <span className="sol-res-legend-item">
          <span className="sol-res-swatch sol-res-swatch--solid" />
          {t.t('res.legendCollected')}
        </span>
        <span className="sol-res-legend-item">
          <span className="sol-res-swatch sol-res-swatch--striped" />
          {t.t('res.legendPending')}
        </span>
        <span className="sol-res-legend-item">
          <span className="sol-res-swatch sol-res-swatch--dashed" />
          {t.t('res.legendProjected')}
        </span>
      </div>

      {/* 3 KPI Cards (AResumen.dc.html lines 55-75) */}
      <section className="sol-res-kpis">
        <div className="sol-res-kpi-card">
          <strong className="sol-res-kpi-val">
            {new Intl.NumberFormat(t.locale).format(snap.guardiasCount)}
          </strong>
          <span className="sol-res-kpi-label">{t.t('res.kpiGuardias')}</span>
        </div>

        <div className="sol-res-kpi-card">
          <strong className="sol-res-kpi-val">
            {new Intl.NumberFormat(t.locale).format(snap.hoursWorked)} h
          </strong>
          <span className="sol-res-kpi-label">{t.t('res.kpiWorked')}</span>
        </div>

        <div className="sol-res-kpi-card sol-res-kpi-card--ratio">
          <span className="sol-res-ratio-bar" aria-hidden="true">
            <span className="sol-res-ratio-day" style={{ width: `${barDayWidth}%` }}>
              <IconSun size={13} strokeWidth={2.4} />
            </span>
            <span className="sol-res-ratio-night">
              <IconMoon size={12} strokeWidth={2.4} />
            </span>
          </span>
          <span className="sol-res-kpi-label">
            {snap.hoursWorked > 0
              ? t.t('res.kpiDayPct', { pct: snap.dayPct })
              : t.t('res.kpiNoData')}
          </span>
        </div>
      </section>

      {/* By Institution Breakdown Card (AResumen.dc.html lines 77-87) */}
      <section className="sol-res-inst-card">
        <span className="sol-eyebrow">{t.t('res.byInstitution')}</span>
        {snap.byInstitution.length === 0 ? (
          <p className="sol-muted" style={{ marginTop: 0 }}>
            {t.t('res.emptyInsts')}
          </p>
        ) : (
          <>
            <span className="sol-res-inst-bar" aria-hidden="true">
              {snap.byInstitution.map((item) => (
                <span
                  key={item.institutionId}
                  style={{
                    flexGrow: Math.max(1, item.amount),
                    background: item.color,
                  }}
                />
              ))}
            </span>
            <div className="sol-res-inst-legend">
              {snap.byInstitution.map((item, idx) => {
                const isLast =
                  idx === snap.byInstitution.length - 1 && snap.byInstitution.length > 1;
                return (
                  <span
                    key={item.institutionId}
                    className={`sol-res-inst-item ${isLast ? 'is-last' : ''}`}
                  >
                    <span className="sol-res-inst-name" style={{ color: item.color }}>
                      {item.name}
                    </span>
                    <b>{item.pct}%</b>
                  </span>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
