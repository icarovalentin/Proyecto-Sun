import { useMemo, useState } from 'react';
import {
  isGuardiaLocked,
  periodOf,
  sumAmounts,
  type Batch,
  type Cobro,
  type IsoDate,
} from '@sun/core';
import { capitalize } from '../calendar/calendarModel';
import { IconCheck, IconChevronDown, IconClock, IconLock } from '../components/Icons';
import { ClockDial, SplitDayCell } from '../components/SolsticioUI';
import { useSun } from '../data/SunContext';
import {
  availablePeriods,
  defaultFinancePeriod,
  filterGuardias,
  groupGuardiasByWeek,
  overdueSummary,
  shortWeekday2,
  summarizeFinancePeriod,
  visibleBatchesForPeriod,
  type PeriodFilter,
} from '../finanzas/finanzasModel';
import type { AppRoute } from '../routes';

export interface FinanzasScreenProps {
  activeLens: 'finanzas' | 'guardias';
  initialPeriodFilter?: PeriodFilter;
  initialInstitutionId?: string | null;
  onNavigate: (
    route: AppRoute,
    opts?: {
      date?: IsoDate;
      editId?: string;
      batchKey?: string;
      institutionId?: string | null;
      periodFilter?: PeriodFilter;
    },
  ) => void;
}

function cleanShortDate(text: string): string {
  return text.replace(/\.$/, '').trim();
}

/**
 * Solsticio Guardias & Finanzas (AFinanzas.dc.html + AGuardias.dc.html).
 * Two lenses in one screen with period selector, KPI donut, overdue claim alert,
 * batch lock toggles (R8-R12), and week-grouped shifts.
 */
export function FinanzasScreen({
  activeLens,
  initialPeriodFilter,
  initialInstitutionId = null,
  onNavigate,
}: FinanzasScreenProps) {
  const { store, state } = useSun();
  const { t, today, institutions, guardias, cobros, batches } = state;

  const currentPeriod = periodOf(today);
  const periods = useMemo(
    () => availablePeriods(guardias, batches, currentPeriod),
    [guardias, batches, currentPeriod],
  );

  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>(
    () => initialPeriodFilter ?? defaultFinancePeriod(batches, today),
  );
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [filterInstitutionId, setFilterInstitutionId] = useState<string | null>(
    initialInstitutionId,
  );
  const [toastBatch, setToastBatch] = useState<{ cobro: Cobro; instName: string } | null>(null);
  const [lockedHintKey, setLockedHintKey] = useState<string | null>(null);

  const institutionsById = useMemo(
    () => new Map(institutions.map((i) => [i.id, i])),
    [institutions],
  );

  const kpi = useMemo(() => summarizeFinancePeriod(batches, periodFilter), [batches, periodFilter]);
  const overdue = useMemo(() => overdueSummary(batches), [batches]);
  const visibleBatches = useMemo(
    () => visibleBatchesForPeriod(batches, periodFilter),
    [batches, periodFilter],
  );

  const guardiasFiltered = useMemo(
    () => filterGuardias(guardias, periodFilter, filterInstitutionId),
    [guardias, periodFilter, filterInstitutionId],
  );
  const guardiasSummary = useMemo(
    () => ({
      count: guardiasFiltered.length,
      hours: guardiasFiltered.reduce((acc, g) => acc + g.hours, 0),
      total: sumAmounts(guardiasFiltered.map((g) => g.amount)),
    }),
    [guardiasFiltered],
  );
  const weekGroups = useMemo(
    () => groupGuardiasByWeek(guardiasFiltered, t.locale),
    [guardiasFiltered, t.locale],
  );

  const currentYear = today.slice(0, 4);
  const formatPeriodButtonLabel = (pf: PeriodFilter) => {
    if (pf === 'all') return t.t('fin.periodAll');
    const opts: Intl.DateTimeFormatOptions =
      pf.slice(0, 4) === currentYear ? { month: 'long' } : { month: 'long', year: 'numeric' };
    return capitalize(t.date(`${pf}-01`, opts));
  };

  const monthOnlyLabel = (period: string) => capitalize(t.date(`${period}-01`, { month: 'long' }));

  const formatBatchMeta = (b: Batch) => {
    if (b.status === 'cobrado' && b.cobro) {
      const dateStr = cleanShortDate(t.date(b.cobro.paidOn, { day: 'numeric', month: 'short' }));
      return t.t('fin.batchMeta', {
        count: b.count,
        when: t.t('fin.paidOn', { date: dateStr }),
      });
    }
    const dueStr = cleanShortDate(t.date(b.dueDate, { day: 'numeric', month: 'short' }));
    const when =
      b.status === 'atrasado'
        ? t.t('fin.duePast', { date: dueStr })
        : t.t('fin.dueFuture', { date: dueStr });
    return t.t('fin.batchMeta', { count: b.count, when });
  };

  const statusPillLabel = (status: Batch['status']) => {
    if (status === 'atrasado') return t.t('fin.statusVencido');
    if (status === 'cobrado') return t.t('fin.statusCobrado');
    return t.t('fin.statusPendiente');
  };

  const handleMarkPaid = async (b: Batch) => {
    const cobro = await store.markBatchPaid(b.institutionId, b.period, { paidOn: today });
    const instName = institutionsById.get(b.institutionId)?.name ?? b.institutionId;
    setToastBatch({ cobro, instName });
  };

  const handleUndoPaid = async () => {
    if (!toastBatch) return;
    await store.unmarkBatchPaid(toastBatch.cobro);
    setToastBatch(null);
  };

  const filterInstName = filterInstitutionId
    ? institutionsById.get(filterInstitutionId)?.name
    : undefined;

  return (
    <div className="sol-page sol-gf-page">
      {/* Header shared by Finanzas & Guardias lenses (AFinanzas.dc.html / AGuardias.dc.html) */}
      <header className="sol-gf-header">
        <div className="sol-gf-title-row">
          <h1 className="sol-h1">{t.t('fin.title')}</h1>
        </div>
        <div className="sol-gf-controls">
          <div role="tablist" aria-label={t.t('fin.title')} className="sol-gf-tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeLens === 'finanzas'}
              className={`sol-gf-tab ${activeLens === 'finanzas' ? 'is-active' : ''}`}
              onClick={() => onNavigate('finanzas')}
            >
              {t.t('fin.tabFinanzas')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeLens === 'guardias'}
              className={`sol-gf-tab ${activeLens === 'guardias' ? 'is-active' : ''}`}
              onClick={() => onNavigate('guardias')}
            >
              {t.t('fin.tabGuardias')}
            </button>
          </div>

          <div className="sol-gf-period-wrap">
            <button
              type="button"
              className="sol-gf-period-btn"
              aria-haspopup="listbox"
              aria-expanded={periodMenuOpen}
              aria-label={`${t.t('fin.periodLabel')}: ${formatPeriodButtonLabel(periodFilter)}`}
              onClick={() => setPeriodMenuOpen((open) => !open)}
            >
              <span>{formatPeriodButtonLabel(periodFilter)}</span>
              <IconChevronDown size={16} />
            </button>

            {periodMenuOpen && (
              <div
                role="listbox"
                aria-label={t.t('fin.periodLabel')}
                className="sol-gf-period-menu"
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={periodFilter === 'all'}
                  className={`sol-gf-period-opt ${periodFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => {
                    setPeriodFilter('all');
                    setPeriodMenuOpen(false);
                  }}
                >
                  {t.t('fin.periodAll')}
                </button>
                {periods.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="option"
                    aria-selected={periodFilter === p}
                    className={`sol-gf-period-opt ${periodFilter === p ? 'is-active' : ''}`}
                    onClick={() => {
                      setPeriodFilter(p);
                      setPeriodMenuOpen(false);
                    }}
                  >
                    {formatPeriodButtonLabel(p)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {activeLens === 'finanzas' ? (
        <div key="lens-finanzas" className="sol-gf-lens">
          {/* Monthly Totals Donut Card (AFinanzas.dc.html lines 36-54) */}
          <section
            aria-label={`${t.t('fin.generado')} ${formatPeriodButtonLabel(periodFilter)}`}
            className="sol-gf-donut-card"
          >
            <ClockDial
              mode="full24"
              customGradient={
                kpi.total > 0
                  ? `conic-gradient(#12805C 0deg ${Math.round(kpi.pct * 3.6)}deg, #FF7A1A ${Math.round(kpi.pct * 3.6)}deg 360deg)`
                  : 'conic-gradient(var(--track) 0deg 360deg)'
              }
              size={118}
              inset={16}
              innerBg="var(--card)"
            >
              <span className="sol-gf-pct">{kpi.pct}%</span>
              <span className="sol-gf-pct-sub">{t.t('cal.pctCobrado')}</span>
            </ClockDial>

            <div className="sol-gf-donut-meta">
              <div className="sol-gf-generado">
                <span className="sol-eyebrow">{t.t('fin.generado')}</span>
                <strong className="sol-gf-generado-val">{t.money(kpi.total)}</strong>
              </div>
              <div className="sol-gf-kpis">
                <span className="sol-gf-kpi-row">
                  <span
                    className="sol-inst-dot sol-inst-dot--md"
                    style={{ background: '#12805C' }}
                  />
                  <span>{t.t('cal.cobrado')}</span>
                  <b>{t.money(kpi.collected)}</b>
                </span>
                <span className="sol-gf-kpi-row">
                  <span
                    className="sol-inst-dot sol-inst-dot--md"
                    style={{ background: '#FF7A1A' }}
                  />
                  <span>{t.t('cal.pendiente')}</span>
                  <b>{t.money(kpi.pending)}</b>
                </span>
              </div>
            </div>
          </section>

          {/* Overdue Batches Alert (AFinanzas.dc.html lines 56-62) */}
          {overdue.count > 0 && overdue.firstBatch && (
            <section role="alert" className="sol-gf-overdue">
              <span className="sol-gf-overdue-icon" aria-hidden="true">
                <IconClock size={17} />
              </span>
              <span className="sol-gf-overdue-text">
                {overdue.count === 1
                  ? t.t('fin.overdueOne', { days: overdue.maxDaysOverdue })
                  : t.t('fin.overdueMany', { count: overdue.count })}{' '}
                <b>{t.money(overdue.total)}</b>
              </span>
              <button
                type="button"
                className="sol-gf-claim-btn"
                onClick={() => onNavigate('lote', { batchKey: overdue.firstBatch!.key })}
              >
                {t.t('fin.claim')}
              </button>
            </section>
          )}

          {/* Batches Heading + Cards (AFinanzas.dc.html lines 64-93) */}
          <div className="sol-gf-section-head">
            <h2>{t.t('fin.batchesHeading')}</h2>
            <span>
              {visibleBatches.length === 1
                ? t.t('fin.batchesCountOne')
                : t.t('fin.batchesCountMany', { count: visibleBatches.length })}
            </span>
          </div>

          {visibleBatches.length === 0 ? (
            <section className="sol-card">
              <p className="sol-muted" style={{ marginTop: 0 }}>
                {t.t('fin.emptyBatches')}
              </p>
            </section>
          ) : (
            <div className="sol-gf-batches">
              {visibleBatches.map((b) => {
                const inst = institutionsById.get(b.institutionId);
                const locked = b.status === 'cobrado';
                return (
                  <article key={b.key} className={`sol-batch-card ${locked ? 'is-locked' : ''}`}>
                    <div className="sol-batch-top">
                      <span className="sol-batch-inst">
                        <span
                          className="sol-inst-dot sol-inst-dot--lg"
                          style={{ background: inst?.color ?? '#3E3A4D' }}
                        />
                        <strong>{inst?.name ?? b.institutionId}</strong>
                        <span className="sol-batch-month">· {monthOnlyLabel(b.period)}</span>
                      </span>
                      <span className={`sol-pill sol-pill--${b.status}`}>
                        {locked && <IconLock size={11} />}
                        {statusPillLabel(b.status)}
                      </span>
                    </div>

                    <div className="sol-batch-bottom">
                      <button
                        type="button"
                        className="sol-batch-open"
                        onClick={() => onNavigate('lote', { batchKey: b.key })}
                      >
                        <strong className="sol-batch-amount">{t.money(b.total)}</strong>
                        <span className="sol-batch-meta">{formatBatchMeta(b)}</span>
                      </button>

                      {!locked && (
                        <button
                          type="button"
                          className="sol-batch-pay-btn"
                          onClick={() => void handleMarkPaid(b)}
                        >
                          <IconCheck size={14} strokeWidth={2.6} />
                          <span>{t.t('fin.markPaid')}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div key="lens-guardias" className="sol-gf-lens">
          {/* Institution Filter Chips (AGuardias.dc.html lines 34-41) */}
          <div role="group" aria-label={t.t('cal.filterLabel')} className="sol-gf-inst-chips">
            <button
              type="button"
              aria-pressed={filterInstitutionId === null}
              className={`sol-gf-inst-chip ${filterInstitutionId === null ? 'is-active' : ''}`}
              onClick={() => setFilterInstitutionId(null)}
            >
              {t.t('cal.filterAll')}
            </button>
            {institutions.map((inst) => {
              const on = filterInstitutionId === inst.id;
              return (
                <button
                  key={inst.id}
                  type="button"
                  aria-pressed={on}
                  className={`sol-gf-inst-chip ${on ? 'is-active' : ''}`}
                  onClick={() => setFilterInstitutionId(on ? null : inst.id)}
                >
                  <span className="sol-inst-dot" style={{ background: inst.color }} />
                  <span>{inst.name}</span>
                </button>
              );
            })}
          </div>

          <p className="sol-gf-summary">
            {filterInstName
              ? `${t.t('fin.showingOnly', { inst: filterInstName })} · ${guardiasSummary.count} guardias · ${t.money(guardiasSummary.total)}`
              : `${t.t('cal.summaryCounts', { count: guardiasSummary.count, hours: guardiasSummary.hours })} ${t.money(guardiasSummary.total)} ${t.t('cal.projected')}`}
          </p>

          {lockedHintKey && (
            <section role="alert" className="sol-cal-alert" style={{ marginInline: 16 }}>
              <span className="sol-cal-alert-icon" aria-hidden="true">
                <IconLock size={15} />
              </span>
              <span style={{ flex: 1 }}>{t.t('fin.lockedJumpHint')}</span>
              <button
                type="button"
                className="sol-mini-btn"
                onClick={() => onNavigate('lote', { batchKey: lockedHintKey })}
              >
                {t.t('fin.openBatch')}
              </button>
            </section>
          )}

          {weekGroups.length === 0 ? (
            <section className="sol-card" style={{ marginTop: 10 }}>
              <p className="sol-muted" style={{ marginTop: 0 }}>
                {t.t('fin.emptyGuardias')}
              </p>
            </section>
          ) : (
            <div className="sol-gf-week-list">
              {weekGroups.map((group) => (
                <div key={group.key} className="sol-gf-week-group">
                  <span className="sol-gf-week-head">{group.label}</span>
                  {group.guardias.map((g) => {
                    const inst = institutionsById.get(g.institutionId);
                    const color = inst?.color ?? '#3E3A4D';
                    const isHoliday = g.tipoDia === 'feriado';
                    const locked = isGuardiaLocked(g, cobros);
                    const isDone = locked || g.date < today;
                    const dayTypeLabel =
                      g.tipoDia === 'semana'
                        ? t.t('fin.dayWorkday')
                        : t.t(`tipoDia.${g.tipoDia}`).toLowerCase();
                    const detail = `${t.t(`jornada.${g.jornada}`)} ${g.start.slice(0, 2)}–${g.end.slice(0, 2)} · ${dayTypeLabel}`;
                    const statusLabel = locked
                      ? t.t('fin.statusCobrado')
                      : isDone
                        ? t.t('fin.statusHecha')
                        : t.t('fin.statusAgendada');

                    return (
                      <button
                        key={g.id}
                        type="button"
                        className="sol-gf-row"
                        onClick={() => {
                          if (locked) {
                            setLockedHintKey(`${g.institutionId}|${periodOf(g.date)}`);
                          } else {
                            setLockedHintKey(null);
                            onNavigate('registro', { editId: g.id });
                          }
                        }}
                      >
                        <span className={`sol-gf-row-date ${isHoliday ? 'is-holiday' : ''}`}>
                          <span className="sol-gf-row-wd">{shortWeekday2(g.date, t.locale)}</span>
                          <span className="sol-gf-row-day">{Number(g.date.slice(8, 10))}</span>
                        </span>

                        <SplitDayCell
                          size="sm"
                          topColor={g.jornada === 'diurna' ? color : null}
                          bottomColor={g.jornada === 'nocturna' ? color : null}
                          locked={locked}
                        />

                        <span className="sol-gf-row-body">
                          <strong>{inst?.name ?? g.institutionId}</strong>
                          <span>{detail}</span>
                        </span>

                        <span className="sol-gf-row-end">
                          <strong>{t.money(g.amount)}</strong>
                          <span className={`sol-gf-row-status ${isDone ? 'is-done' : ''}`}>
                            {locked && <IconLock size={10} />}
                            {statusLabel}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Undo toast after marking a batch as paid */}
      {toastBatch && (
        <div role="status" aria-live="polite" className="sol-undo-toast">
          <span>{t.t('fin.paidToast', { inst: toastBatch.instName })}</span>
          <button type="button" className="sol-undo-btn" onClick={() => void handleUndoPaid()}>
            {t.t('cal.undo')}
          </button>
        </div>
      )}
    </div>
  );
}
