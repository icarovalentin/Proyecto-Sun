import { useCallback, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { IsoDate } from '@sun/core';
import { capitalize } from '../calendar/calendarModel';
import { NoticeBell } from '../equipos/Notices';
import { SolEmptyState } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import { BillingAlertBanner } from '../finanzas/BillingAlertBanner';
import { availablePeriods, billingNotices } from '../finanzas/finanzasModel';
import {
  availableYears,
  computeResumen,
  computeRevenueGoal,
  type ResumenScope,
} from '../resumen/resumenModel';
import { ResumenDesktop } from '../resumen/ResumenDesktop';
import { ResumenStatisticsCard } from '../resumen/ResumenStatisticsCard';
import { RevenueGoalCard } from '../resumen/RevenueGoalCard';
import type { AppRoute } from '../routes';
import { instInkStyle } from '../ui/instInk';
import { shortName } from '../ui/names';
import { DISPLAY, PATH, Svg, eyebrow } from '../ui/sol';
import { useDesktop } from '../ui/useDesktop';
import { SolAmberNotice } from '../ui/amberNotice';
import { useDismiss } from '../ui/useDismiss';

const EMPTY_RAY_ANGLES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

/**
 * Solsticio Resumen, ported 1:1 from docs/visual-reference/html/07-resumen.html:
 * hero totals, 12-ray "Sol del año", 3 KPI cards and the institution split.
 */
export function ResumenScreen({
  onNavigate,
}: {
  onNavigate?: (
    route: AppRoute,
    opts?: { date?: IsoDate; batchKey?: string; periodFilter?: 'all' },
  ) => void;
} = {}) {
  const { state, store } = useSun();
  const { t, today, institutions, guardias, batches, prefs } = state;
  const desktop = useDesktop();

  const currentYear = today.slice(0, 4);
  const currentPeriod = today.slice(0, 7);

  const years = useMemo(() => availableYears(guardias, today), [guardias, today]);
  const periods = useMemo(
    () => availablePeriods(guardias, batches, currentPeriod),
    [guardias, batches, currentPeriod],
  );

  const [scope, setScope] = useState<ResumenScope>({ kind: 'year', year: currentYear });
  const [menuOpen, setMenuOpen] = useState(false);
  const scopeMenuRef = useRef<HTMLDivElement>(null);
  const scopeMenuButton = useRef<HTMLButtonElement>(null);
  const closeScopeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, closeScopeMenu, scopeMenuRef, scopeMenuButton);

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

  const revenueGoal = useMemo(
    () => computeRevenueGoal({ goal: prefs.monthlyGoal, scope, guardias, today }),
    [prefs.monthlyGoal, scope, guardias, today],
  );

  const notices = useMemo(() => billingNotices(batches, today), [batches, today]);
  const billingAlerts = onNavigate && (
    <BillingAlertBanner
      t={t}
      notices={notices}
      compact
      desktop={desktop}
      institutionName={(id) => institutions.find((institution) => institution.id === id)?.name}
      onOpenBatch={(batchKey) => onNavigate('lote', { batchKey })}
      onViewBilling={() => onNavigate('finanzas', { periodFilter: 'all' })}
    />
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
  const nf = new Intl.NumberFormat(t.locale);
  const STRIPE =
    'repeating-linear-gradient(45deg, rgb(255, 122, 26) 0px, rgb(255, 122, 26) 2px, transparent 2px, transparent 5px)';

  const kpiCard: CSSProperties = {
    padding: 12,
    borderRadius: 20,
    background: 'var(--cell)',
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  };
  const kpiVal: CSSProperties = { fontFamily: DISPLAY, fontSize: 22, fontWeight: 800 };
  const kpiLabel: CSSProperties = { fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' };
  const legendItem: CSSProperties = { display: 'flex', alignItems: 'center', gap: 5 };
  const swatch: CSSProperties = { width: 10, height: 10, borderRadius: 3 };
  const menuOpt = (on: boolean): CSSProperties => ({
    height: 40,
    padding: '0px 12px',
    borderRadius: 14,
    border: 'none',
    textAlign: 'left',
    background: on ? 'var(--ink)' : 'transparent',
    color: on ? 'var(--bg)' : 'var(--ink)',
    font: `${on ? 800 : 700} 13px Manrope, sans-serif`,
    whiteSpace: 'nowrap',
  });

  const insts = snap.byInstitution;

  const desktopStats = useMemo(() => {
    const scoped = guardias.filter((g) => {
      if (g.deletedAt) return false;
      if (scope.kind === 'year') return g.date.startsWith(scope.year);
      if (scope.kind === 'month') return g.date.slice(0, 7) === scope.period;
      return true;
    });
    const months = new Set(scoped.map((g) => g.date.slice(0, 7)));
    const monthsCount = months.size;
    const avgPerMonth = monthsCount > 0 ? Math.round(snap.generated / monthsCount) : 0;
    const dayCount = scoped.filter((g) => g.jornada === 'diurna').length;
    const nightCount = scoped.filter((g) => g.jornada === 'nocturna').length;

    let bestMonth: { name: string; count: number; total: number } | null = null;
    const activeRays = snap.rays.filter((r) => !r.isEmpty && !r.isProjected && r.total > 0);
    for (const r of activeRays) {
      if (!bestMonth || r.total > bestMonth.total) {
        const count = guardias.filter(
          (g) => !g.deletedAt && g.date.slice(0, 7) === r.period,
        ).length;
        bestMonth = {
          name: capitalize(t.date(`${r.period}-01`, { month: 'long' })),
          count,
          total: r.total,
        };
      }
    }

    let onTime = 0;
    let days1to30 = 0;
    let over30 = 0;
    for (const b of batches) {
      if (b.status === 'pendiente') onTime += b.total;
      else if (b.status === 'atrasado') {
        if (b.daysOverdue <= 30) days1to30 += b.total;
        else over30 += b.total;
      }
    }

    return {
      monthsCount,
      avgPerMonth,
      dayCount,
      nightCount,
      bestMonth,
      aging: { onTime, days1to30, over30 },
    };
  }, [guardias, scope, snap, batches, t]);

  const scopeMenuEl = (
    <div ref={scopeMenuRef} style={{ position: 'relative' }}>
      <button
        ref={scopeMenuButton}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((o) => !o)}
        style={{
          height: desktop ? 42 : 40,
          padding: desktop ? '0 16px' : '0px 12px 0px 14px',
          borderRadius: desktop ? 21 : 20,
          border: '1.5px solid var(--line)',
          background: 'transparent',
          color: 'var(--ink)',
          font: `800 ${desktop ? 13.5 : 13}px Manrope, sans-serif`,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          whiteSpace: 'nowrap',
        }}
      >
        {scopeButtonLabel}
        <Svg size={16} sw={2.2}>
          {PATH.chevronDown}
        </Svg>
      </button>
      {menuOpen && (
        <div
          className="sol-overlay-surface"
          role="listbox"
          style={{
            position: 'absolute',
            right: 0,
            top: 46,
            zIndex: 20,
            minWidth: 170,
            maxHeight: 320,
            overflowY: 'auto',
            padding: 6,
            borderRadius: 20,
            background: 'var(--cell)',
            boxShadow: 'var(--dialog-shadow)',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {years.map((y) => {
            const selected = scope.kind === 'year' && scope.year === y;
            return (
              <button
                key={y}
                type="button"
                role="option"
                aria-selected={selected}
                style={menuOpt(selected)}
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
            style={menuOpt(scope.kind === 'all')}
            onClick={() => {
              setScope({ kind: 'all' });
              setMenuOpen(false);
            }}
          >
            {t.t('res.scopeAll')}
          </button>
          {periods.map((p) => {
            const selected = scope.kind === 'month' && scope.period === p;
            return (
              <button
                key={p}
                type="button"
                role="option"
                aria-selected={selected}
                style={menuOpt(selected)}
                onClick={() => {
                  setScope({ kind: 'month', period: p });
                  setMenuOpen(false);
                }}
              >
                {capitalize(t.date(`${p}-01`, { month: 'long', year: 'numeric' }))}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const emptyArtEl = (
    <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
      {EMPTY_RAY_ANGLES.map((deg, idx) => (
        <rect
          key={deg}
          x="73"
          y="6"
          width="4"
          height={idx % 3 === 0 ? 10 : idx % 3 === 1 ? 16 : 22}
          rx="2"
          fill="var(--line)"
          transform={`rotate(${deg} 75 75)`}
        />
      ))}
      <circle cx="75" cy="75" r="36" fill="var(--soft)" />
      <path d="M55 70 Q75 98 95 70 Q75 88 55 70 Z" fill="var(--dashed)" />
    </svg>
  );

  const sunFigureEl = (
    <figure
      role="img"
      aria-label={t.t('res.sunAriaLabel')}
      style={{ margin: '4px auto 0px', position: 'relative', width: 300, height: 300 }}
    >
      {snap.rays.map((r) => {
        const hasPending = !r.isEmpty && !r.isProjected && r.pendingHeight > 0;
        const border = r.isProjected
          ? '1.5px dashed var(--muted)'
          : r.isEmpty
            ? '1.5px dashed var(--line)'
            : hasPending
              ? '1.5px solid rgb(255, 122, 26)'
              : 'none';
        const muted = r.isProjected || r.isEmpty;
        return (
          <div
            key={r.period}
            style={{ position: 'absolute', inset: 0, transform: `rotate(${r.deg}deg)` }}
          >
            <div
              style={{
                position: 'absolute',
                left: '50%',
                marginLeft: -8,
                width: 16,
                bottom: 196,
                height: r.height,
                borderRadius: 8,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                border,
                boxSizing: 'border-box',
              }}
            >
              <div style={{ height: r.pendingHeight, background: STRIPE }} />
              <div
                style={{
                  flex: '1 1 0%',
                  background: muted ? 'transparent' : 'rgb(255, 122, 26)',
                }}
              />
            </div>
            <span
              style={{
                position: 'absolute',
                left: '50%',
                bottom: r.labelBottom,
                width: 24,
                marginLeft: -12,
                textAlign: 'center',
                transform: `rotate(${r.neg}deg)`,
                fontSize: 10,
                fontWeight: 800,
                color: muted ? 'var(--muted)' : 'var(--ink)',
              }}
            >
              {r.letter}
            </span>
          </div>
        );
      })}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: 84,
          height: 84,
          margin: '-42px 0px 0px -42px',
          borderRadius: '50%',
          background: 'var(--hero-bg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg width="54" height="54" viewBox="0 0 30 30" aria-hidden="true">
          <path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="#FF7A1A" />
        </svg>
      </div>
    </figure>
  );

  const sunLegendEl = (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        gap: 14,
        fontSize: 11,
        fontWeight: 700,
        color: 'var(--muted)',
        marginTop: -6,
      }}
    >
      <span style={legendItem}>
        <span style={{ ...swatch, background: 'rgb(255, 122, 26)' }} />
        {t.t('res.legendCollected')}
      </span>
      <span style={legendItem}>
        <span
          style={{
            ...swatch,
            border: '1.5px solid rgb(255, 122, 26)',
            boxSizing: 'border-box',
            background:
              'repeating-linear-gradient(45deg, rgb(255, 122, 26) 0px, rgb(255, 122, 26) 2px, transparent 2px, transparent 4px)',
          }}
        />
        {t.t('res.legendPending')}
      </span>
      <span style={legendItem}>
        <span style={{ ...swatch, border: '1.5px dashed var(--muted)', boxSizing: 'border-box' }} />
        {t.t('res.legendProjected')}
      </span>
    </div>
  );

  const rateWarningsEl = snap.monthRateWarnings.map((w, idx) => (
    <SolAmberNotice key={`${w.institutionId}-${w.period}-${idx}`}>
      {t.t('res.rateWarning', {
        institution: w.institutionName,
        tipoDia: t.t(`tipoDia.${w.tipoDia}`),
        rate: t.money(w.rate),
        baseRate: t.money(w.baseRate),
        ratio: w.maxRatio.toFixed(1),
      })}
    </SolAmberNotice>
  ));

  if (desktop) {
    const desktopSub =
      scope.kind === 'year'
        ? t.t('res.monthsRange', { year: scope.year })
        : scope.kind === 'month'
          ? capitalize(t.date(`${scope.period}-01`, { month: 'long', year: 'numeric' }))
          : t.t('res.generatedAll');
    return (
      <ResumenDesktop
        t={t}
        subtitle={desktopSub}
        scopeSelector={scopeMenuEl}
        sunFigure={
          <div>
            {sunFigureEl}
            {sunLegendEl}
          </div>
        }
        rateWarnings={rateWarningsEl}
        emptyArt={emptyArtEl}
        hasGuardias={guardias.length > 0}
        snap={snap}
        monthsCount={desktopStats.monthsCount}
        avgPerMonth={desktopStats.avgPerMonth}
        dayCount={desktopStats.dayCount}
        nightCount={desktopStats.nightCount}
        barDayWidth={barDayWidth}
        bestMonth={desktopStats.bestMonth}
        aging={desktopStats.aging}
        revenueGoal={revenueGoal}
        billingAlerts={billingAlerts}
        onSaveGoal={async (goal) => {
          await store.savePrefs({ monthlyGoal: goal });
        }}
        onRemoveGoal={async () => {
          await store.savePrefs({ monthlyGoal: null });
        }}
        onEmptyAction={() => onNavigate?.('registro', { date: today })}
      />
    );
  }

  return (
    <div
      style={{
        position: 'relative',
        boxSizing: 'border-box',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
      }}
    >
      <header
        style={{
          padding: '20px 20px 0px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: 28,
            fontWeight: 800,
            letterSpacing: -0.8,
          }}
        >
          {titleNode}
        </h1>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {scopeMenuEl}
          <NoticeBell />
        </span>
      </header>
      {billingAlerts}

      {guardias.length === 0 ? (
        <SolEmptyState
          paddingTop={50}
          art={emptyArtEl}
          title={t.t('empty.resTitle')}
          body={t.t('empty.resBody')}
          action={t.t('empty.loadGuardia')}
          onAction={() => onNavigate?.('registro', { date: today })}
        />
      ) : (
        <>
          {snap.monthRateWarnings.length > 0 && (
            <div
              style={{ padding: '8px 20px 0px', display: 'flex', flexDirection: 'column', gap: 6 }}
            >
              {rateWarningsEl}
            </div>
          )}
          <section
            style={{ padding: '8px 20px 0px', display: 'flex', flexDirection: 'column', gap: 2 }}
          >
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>
              {subtitleLabel}
            </span>
            <span
              style={{
                fontFamily: DISPLAY,
                fontSize: 36,
                fontWeight: 800,
                letterSpacing: -1.2,
                lineHeight: '1.05',
              }}
            >
              {t.money(snap.generated)}
            </span>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
              {t.t('res.collectedCount', { amount: t.money(snap.collected) })} ·{' '}
              <span style={{ color: 'var(--sol-ink-badge)' }}>
                {t.t('res.pendingCount', { amount: t.money(snap.pending) })}
              </span>
            </span>
          </section>

          {sunFigureEl}

          {sunLegendEl}

          <section
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0px, 1fr))',
              gap: 8,
              padding: '14px 16px 0px',
            }}
          >
            <div style={kpiCard}>
              <span style={kpiVal}>{nf.format(snap.guardiasCount)}</span>
              <span style={kpiLabel}>{t.t('res.kpiGuardias')}</span>
            </div>
            <div style={kpiCard}>
              <span style={kpiVal}>{nf.format(snap.hoursWorked)} h</span>
              <span style={kpiLabel}>{t.t('res.kpiWorked')}</span>
            </div>
            <div style={{ ...kpiCard, gap: 6 }}>
              <span
                aria-hidden="true"
                style={{ display: 'flex', height: 22, borderRadius: 11, overflow: 'hidden' }}
              >
                <span
                  style={{
                    width: `${barDayWidth}%`,
                    background: 'rgb(255, 178, 122)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#1D1B2C"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M2 12h2M20 12h2" />
                  </svg>
                </span>
                <span
                  style={{
                    flex: '1 1 0%',
                    background: 'var(--ink)',
                    color: 'var(--bg)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
                  </svg>
                </span>
              </span>
              <span style={kpiLabel}>
                {snap.hoursWorked > 0
                  ? t.t('res.kpiDayPct', { pct: snap.dayPct })
                  : t.t('res.kpiNoData')}
              </span>
            </div>
          </section>

          <RevenueGoalCard
            t={t}
            snapshot={revenueGoal}
            avgPerMonth={desktopStats.avgPerMonth}
            onSave={async (goal) => {
              await store.savePrefs({ monthlyGoal: goal });
            }}
            onRemove={async () => {
              await store.savePrefs({ monthlyGoal: null });
            }}
          />

          <section
            style={{
              margin: '8px 16px 0px',
              padding: 14,
              borderRadius: 22,
              background: 'var(--cell)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <span style={eyebrow}>{t.t('res.byInstitution')}</span>
            {insts.length === 0 ? (
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
                {t.t('res.emptyInsts')}
              </span>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  style={{
                    display: 'flex',
                    height: 12,
                    borderRadius: 6,
                    overflow: 'hidden',
                    gap: 3,
                  }}
                >
                  {insts.map((item, idx) => (
                    <span
                      key={item.institutionId}
                      style={
                        idx === insts.length - 1
                          ? { flex: '1 1 0%', background: item.color }
                          : { width: `${item.pct}%`, background: item.color }
                      }
                    />
                  ))}
                </span>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    gap: '8px 14px',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {insts.map((item, idx) => (
                    <span
                      key={item.institutionId}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        ...(idx === insts.length - 1 && insts.length > 1
                          ? { textAlign: 'right' as const }
                          : null),
                      }}
                    >
                      <span className="sol-inst-ink" style={instInkStyle(item.color)}>
                        {shortName(item.name)}
                      </span>
                      <b>{item.pct}%</b>
                    </span>
                  ))}
                </div>
              </>
            )}
          </section>
          <ResumenStatisticsCard t={t} snap={snap} />
        </>
      )}
    </div>
  );
}
