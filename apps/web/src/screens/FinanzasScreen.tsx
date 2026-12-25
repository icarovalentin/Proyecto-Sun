import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SolEmptyState, SolIcon } from '../components/Overlays';
import { NoticeBell } from '../equipos/Notices';
import {
  countByTipo,
  filterGuardiasByTipo,
  isGuardiaLocked,
  periodOf,
  sumAmounts,
  totalsByTipo,
  type Batch,
  type Cobro,
  type IsoDate,
} from '@sun/core';
import { capitalize } from '../calendar/calendarModel';
import { useCsvExport } from '../components/ExportCsvSheet';
import { useSun } from '../data/SunContext';
import {
  availablePeriods,
  billingNotices,
  defaultFinancePeriod,
  filterGuardias,
  groupGuardiasByWeek,
  periodGuardiaStats,
  shortWeekday2,
  summarizeFinancePeriod,
  visibleBatchesForPeriod,
  type PeriodFilter,
} from '../finanzas/finanzasModel';
import { BillingAlertBanner } from '../finanzas/BillingAlertBanner';
import { FinanzasDesktop } from '../finanzas/FinanzasDesktop';
import { monthName } from '../ui/names';
import { presentationTipo } from '../finanzas/presentationTipo';
import { useInforme } from '../pdf/useInforme';
import type { AppRoute } from '../routes';
import { abbrevName, tinyName } from '../ui/names';
import { DISPLAY, eyebrow, PATH, Svg } from '../ui/sol';
import { SolBtn, SolDialog } from '../components/Overlays';
import { MiniSplit, StatusChip } from '../ui/parts';
import { useDesktop } from '../ui/useDesktop';
import { SolAmberNotice } from '../ui/amberNotice';
import { useDismiss } from '../ui/useDismiss';

export interface FinanzasScreenProps {
  activeLens: 'finanzas' | 'guardias';
  initialPeriodFilter?: PeriodFilter;
  initialInstitutionId?: string | null;
  onNavigate: (
    route: AppRoute,
    opts?: {
      date?: IsoDate;
      editId?: string;
      guardiaId?: string;
      batchKey?: string;
      institutionId?: string | null;
      periodFilter?: PeriodFilter;
      period?: PeriodFilter;
      returnTo?: AppRoute;
    },
  ) => void;
}

const PAID_TOAST_MS = 8_000;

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
  const desktop = useDesktop();
  const { status: pdfStatus, generate: generatePdf } = useInforme();

  const currentPeriod = periodOf(today);
  const periods = useMemo(
    () => availablePeriods(guardias, batches, currentPeriod),
    [guardias, batches, currentPeriod],
  );

  // Until the user picks a month, follow the lens default (it needs the loaded batches).
  const [periodChoice, setPeriodFilter] = useState<PeriodFilter | null>(
    () => initialPeriodFilter ?? null,
  );
  const periodFilter: PeriodFilter =
    periodChoice ?? defaultFinancePeriod(batches, today, activeLens);
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const periodMenuRef = useRef<HTMLDivElement>(null);
  const periodMenuButton = useRef<HTMLButtonElement>(null);
  const closePeriodMenu = useCallback(() => setPeriodMenuOpen(false), []);
  useDismiss(periodMenuOpen, closePeriodMenu, periodMenuRef, periodMenuButton);
  const [filterInstitutionId, setFilterInstitutionId] = useState<string | null>(
    initialInstitutionId,
  );
  const { openCsv, csvSheet, csvFeedback } = useCsvExport({
    dataset: activeLens === 'guardias' ? 'guardias' : 'cobros',
    period: periodFilter,
    institutionId: filterInstitutionId,
  });
  const [showAtipicas, setShowAtipicas] = useState(true);
  const [toastBatch, setToastBatch] = useState<{ cobro: Cobro; instName: string } | null>(null);
  const [paidError, setPaidError] = useState(false);
  const payingRef = useRef(false);
  // The offer to undo goes away by itself; the lote still has its own "Desmarcar".
  useEffect(() => {
    if (!toastBatch && !paidError) return;
    const id = setTimeout(() => {
      setToastBatch(null);
      setPaidError(false);
    }, PAID_TOAST_MS);
    return () => clearTimeout(id);
  }, [toastBatch, paidError]);
  const [showRecalcInstSelector, setShowRecalcInstSelector] = useState(false);

  const institutionsById = useMemo(
    () => new Map(institutions.map((i) => [i.id, i])),
    [institutions],
  );

  const kpi = useMemo(
    () => summarizeFinancePeriod(batches, periodFilter, guardias, institutions),
    [batches, periodFilter, guardias, institutions],
  );
  const notices = useMemo(() => billingNotices(batches, today), [batches, today]);
  const billingListHeading = useRef<HTMLHeadingElement>(null);
  const showBillingList = () => {
    setPeriodFilter('all');
    billingListHeading.current?.focus();
  };
  const visibleBatches = useMemo(
    () =>
      visibleBatchesForPeriod(
        batches,
        periodFilter,
        institutions.map((i) => i.id),
      ),
    [batches, periodFilter, institutions],
  );

  const periodStats = useMemo(
    () => ({
      ...periodGuardiaStats(batches, periodFilter),
      lotesCount: visibleBatches.length,
      overdueCount: visibleBatches.filter((b) => b.status === 'atrasado').length,
    }),
    [batches, periodFilter, visibleBatches],
  );

  const upcomingBatches = useMemo(
    () =>
      batches
        .filter((b) => b.status !== 'cobrado')
        .slice()
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 3),
    [batches],
  );

  // Infer legacy coverage only in the presentation model, without changing stored data.
  const guardiasForDisplay = useMemo(
    () =>
      guardias.map((g) =>
        g.tipo == null && presentationTipo(g) === 'cobertura'
          ? { ...g, tipo: 'cobertura' as const }
          : g,
      ),
    [guardias],
  );
  const guardiasFiltered = useMemo(
    () =>
      filterGuardias(
        filterGuardiasByTipo(guardiasForDisplay, showAtipicas),
        periodFilter,
        filterInstitutionId,
      ),
    [guardiasForDisplay, periodFilter, filterInstitutionId, showAtipicas],
  );
  const hasAtipicas = useMemo(
    () =>
      filterGuardias(guardiasForDisplay, periodFilter, filterInstitutionId).some(
        (g) => presentationTipo(g) !== 'regular',
      ),
    [guardiasForDisplay, periodFilter, filterInstitutionId],
  );
  const tipoCounts = useMemo(() => countByTipo(guardiasFiltered), [guardiasFiltered]);
  const tipoTotals = useMemo(() => totalsByTipo(guardiasFiltered), [guardiasFiltered]);
  const tipoSummary = (['regular', 'esporadica', 'cobertura'] as const)
    .filter((tipo) => tipoCounts[tipo] > 0)
    .map((tipo) => t.t(`fin.tipoCount${capitalize(tipo)}`, { count: tipoCounts[tipo] }))
    .join(' · ');
  const tipoSummaryAria = (['regular', 'esporadica', 'cobertura'] as const)
    .map(
      (tipo) =>
        `${t.t(`fin.tipoCount${capitalize(tipo)}`, { count: tipoCounts[tipo] })}: ${t.money(tipoTotals[tipo])}`,
    )
    .join(' · ');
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

  const monthOnlyLabel = (period: string) => monthName(t, period, today);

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
    if (payingRef.current) return;
    payingRef.current = true;
    setPaidError(false);
    try {
      const cobro = await store.markBatchPaid(b.institutionId, b.period, { paidOn: today });
      setToastBatch({ cobro, instName: institutionsById.get(b.institutionId)?.name ?? '' });
    } catch {
      setToastBatch(null);
      setPaidError(true);
    } finally {
      payingRef.current = false;
    }
  };

  const recalcButton = useMemo(() => {
    if (activeLens !== 'finanzas' || periodFilter === 'all') return null;
    if (batches.length === 0) return null;
    const periodBatches = batches.filter((b) => b.period === periodFilter);
    const instIds = [...new Set(periodBatches.map((b) => b.institutionId))];

    // If multiple institutions, show a selector dialog instead of direct navigation
    if (instIds.length > 1) {
      return (
        <button
          type="button"
          aria-label={t.t('recal.title')}
          title={t.t('recal.title')}
          onClick={() => setShowRecalcInstSelector(true)}
          style={{
            width: 40,
            height: 40,
            padding: 0,
            borderRadius: 20,
            border: '1.5px solid var(--line)',
            background: 'var(--cell)',
            font: '700 12.5px Manrope, sans-serif',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M23 4v6h-6" />
            <path d="M1 20v-6h6" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
        </button>
      );
    }

    if (instIds.length !== 1) return null;
    return (
      <button
        type="button"
        aria-label={t.t('recal.title')}
        title={t.t('recal.title')}
        onClick={() =>
          onNavigate('recalculacao', { institutionId: instIds[0], period: periodFilter })
        }
        style={{
          width: 40,
          height: 40,
          padding: 0,
          borderRadius: 20,
          border: '1.5px solid var(--line)',
          background: 'var(--cell)',
          font: '700 12.5px Manrope, sans-serif',
          color: 'var(--ink)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M23 4v6h-6" />
          <path d="M1 20v-6h6" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </svg>
      </button>
    );
  }, [activeLens, periodFilter, batches, t, onNavigate]);

  const handleUndoPaid = async () => {
    if (!toastBatch || payingRef.current) return;
    payingRef.current = true;
    try {
      await store.unmarkBatchPaid(toastBatch.cobro);
    } catch {
      setPaidError(true);
    } finally {
      payingRef.current = false;
      setToastBatch(null);
    }
  };

  const filterInstName = filterInstitutionId
    ? institutionsById.get(filterInstitutionId)?.name
    : undefined;

  const recalcInstSelector = useMemo(() => {
    if (!showRecalcInstSelector) return null;
    const periodBatches = batches.filter((b) => b.period === periodFilter);
    const instIds = [...new Set(periodBatches.map((b) => b.institutionId))];
    return (
      <SolDialog
        icon="refresh"
        kind="ink"
        onClose={() => setShowRecalcInstSelector(false)}
        title={t.t('recal.selectInstTitle')}
        text={t.t('recal.selectInstText')}
        actions={
          <>
            {instIds.map((instId) => {
              const inst = institutionsById.get(instId);
              return (
                <SolBtn
                  key={instId}
                  kind="soft"
                  h={54}
                  onClick={() => {
                    setShowRecalcInstSelector(false);
                    onNavigate('recalculacao', { institutionId: instId, period: periodFilter });
                  }}
                >
                  {inst?.name ?? instId}
                </SolBtn>
              );
            })}
            <SolBtn kind="ghost" h={54} onClick={() => setShowRecalcInstSelector(false)}>
              {t.t('common.cancel')}
            </SolBtn>
          </>
        }
      />
    );
  }, [showRecalcInstSelector, batches, periodFilter, institutionsById, t, onNavigate]);

  const deg = Math.round(kpi.pct * 3.6);
  const tab = (on: boolean) =>
    ({
      height: 34,
      padding: '0px 16px',
      borderRadius: 18,
      border: 'none',
      background: on ? 'var(--ink)' : 'transparent',
      color: on ? 'var(--bg)' : 'var(--ink)',
      font: `${on ? 800 : 700} 13px Manrope, sans-serif`,
      display: 'flex',
      alignItems: 'center',
    }) as const;
  const chip = (on: boolean) =>
    ({
      height: 36,
      padding: '0px 12px',
      borderRadius: 18,
      border: on ? 'none' : '1.5px solid var(--line)',
      background: on ? 'var(--ink)' : 'transparent',
      color: on ? 'var(--bg)' : 'var(--ink)',
      font: '800 12.5px Manrope, sans-serif',
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0,
    }) as const;

  const periodMenuEl = (
    <div ref={periodMenuRef} style={{ position: 'relative' }}>
      <button
        ref={periodMenuButton}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={periodMenuOpen}
        aria-label={`${t.t('fin.periodLabel')}: ${formatPeriodButtonLabel(periodFilter)}`}
        onClick={() => setPeriodMenuOpen((open) => !open)}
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
          gap: desktop ? 8 : 6,
          whiteSpace: 'nowrap',
        }}
      >
        {formatPeriodButtonLabel(periodFilter)}
        <Svg size={16} sw={2.2}>
          {PATH.chevronDown}
        </Svg>
      </button>
      {periodMenuOpen && (
        <div
          className="sol-overlay-surface"
          role="listbox"
          aria-label={t.t('fin.periodLabel')}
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
          {(['all', ...periods] as PeriodFilter[]).map((p) => {
            const on = periodFilter === p;
            return (
              <button
                key={p}
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => {
                  setPeriodFilter(p);
                  setPeriodMenuOpen(false);
                }}
                style={{
                  height: 40,
                  padding: '0px 12px',
                  borderRadius: 14,
                  border: 'none',
                  textAlign: 'left',
                  background: on ? 'var(--ink)' : 'transparent',
                  color: on ? 'var(--bg)' : 'var(--ink)',
                  font: `${on ? 800 : 700} 13px Manrope, sans-serif`,
                }}
              >
                {formatPeriodButtonLabel(p)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const guardiasContentEl = (
    <>
      <div
        style={{
          display: 'flex',
          gap: 6,
          padding: desktop ? '4px 0 0' : '14px 16px 0px',
          overflowX: 'auto',
        }}
      >
        <div
          role="group"
          aria-label={t.t('cal.filterLabel')}
          style={{ display: 'flex', gap: 6, flexShrink: 0 }}
        >
          <button
            type="button"
            aria-pressed={filterInstitutionId === null}
            onClick={() => setFilterInstitutionId(null)}
            style={chip(filterInstitutionId === null)}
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
                onClick={() => setFilterInstitutionId(on ? null : inst.id)}
                style={chip(on)}
              >
                <span
                  style={{ width: 8, height: 8, borderRadius: '50%', background: inst.color }}
                />
                {tinyName(inst.name)}
              </button>
            );
          })}
        </div>
        {/* Only where there is something to leave out. */}
        {(hasAtipicas || !showAtipicas) && (
          <div
            role="group"
            aria-label={t.t('fin.filterTipoGroup')}
            style={{ display: 'flex', flexShrink: 0 }}
          >
            <button
              type="button"
              aria-pressed={!showAtipicas}
              aria-label={`${t.t('fin.filterTipoRegular')}: ${t.t('fin.filterTipoHint')}`}
              onClick={() => setShowAtipicas((current) => !current)}
              style={chip(!showAtipicas)}
            >
              {t.t('fin.filterTipoRegular')}
            </button>
          </div>
        )}
      </div>

      <p
        style={{
          margin: desktop ? '2px 0 0' : '10px 20px 0px',
          fontSize: 13,
          fontWeight: 600,
          color: 'var(--muted)',
        }}
      >
        {filterInstName
          ? t.t('fin.showingOnly', { inst: filterInstName })
          : `${t.t('cal.summaryCounts', { count: guardiasSummary.count, hours: guardiasSummary.hours })} ${t.money(guardiasSummary.total)} ${t.t('cal.projected')}`}
      </p>

      {tipoSummary && hasAtipicas && (
        <p className="sol-gf-type-summary" style={{ margin: desktop ? '2px 0 0' : '6px 20px 0px' }}>
          <span aria-hidden="true">{tipoSummary}</span>
          <span className="sol-visually-hidden">{tipoSummaryAria}</span>
        </p>
      )}

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          padding: desktop ? '0' : '8px 16px 0px',
        }}
      >
        {weekGroups.length === 0 && (
          <section
            style={{
              marginTop: 8,
              padding: '14px 16px',
              borderRadius: 20,
              background: 'var(--cell)',
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--muted)',
            }}
          >
            {t.t('fin.emptyGuardias')}
          </section>
        )}
        {weekGroups.map((group) => (
          <Fragment key={group.key}>
            <span style={{ ...eyebrow, padding: '8px 4px 2px' }}>{group.label}</span>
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
              const hasCoverageBadge = presentationTipo(g) === 'cobertura';
              const statusLabel = locked
                ? t.t('fin.statusCobrado')
                : isDone
                  ? t.t('fin.statusHecha')
                  : t.t('fin.statusAgendada');
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-label={[
                    shortWeekday2(g.date, t.locale),
                    Number(g.date.slice(8, 10)),
                    inst?.name ?? t.t('inst.deletedName'),
                    hasCoverageBadge ? t.t('guardia.tipo.cobertura') : '',
                    `${t.t(`jornada.${g.jornada}`)} ${g.start.slice(0, 2)}–${g.end.slice(0, 2)}`,
                    dayTypeLabel,
                    t.money(g.amount),
                    statusLabel,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onClick={() => onNavigate('guardia', { guardiaId: g.id, returnTo: 'guardias' })}
                  style={{
                    minHeight: 62,
                    padding: desktop ? '8px 14px 8px 10px' : '7px 14px 7px 10px',
                    borderRadius: 20,
                    border: 'none',
                    background: 'var(--cell)',
                    color: 'var(--ink)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: desktop ? 12 : 6,
                    boxSizing: 'border-box',
                    textAlign: 'left',
                    font: 'inherit',
                    width: '100%',
                  }}
                >
                  <span
                    style={{
                      width: 34,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      lineHeight: 1.1,
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        color: isHoliday ? 'var(--sol-ink)' : 'var(--muted)',
                      }}
                    >
                      {shortWeekday2(g.date, t.locale)}
                    </span>
                    <span
                      style={{
                        fontFamily: DISPLAY,
                        fontSize: 20,
                        fontWeight: 800,
                        color: isHoliday ? 'var(--sol-ink)' : 'var(--ink)',
                      }}
                    >
                      {Number(g.date.slice(8, 10))}
                    </span>
                  </span>
                  <MiniSplit
                    top={g.jornada === 'diurna' ? color : null}
                    bottom={g.jornada === 'nocturna' ? color : null}
                  />
                  <span
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 1,
                      minWidth: 0,
                    }}
                  >
                    <b className="sol-fin-shift-name" title={inst?.name ?? t.t('inst.deletedName')}>
                      {inst?.name ?? t.t('inst.deletedName')}
                    </b>
                    <span
                      className={
                        hasCoverageBadge
                          ? 'sol-fin-shift-detail has-coverage'
                          : 'sol-fin-shift-detail'
                      }
                    >
                      {hasCoverageBadge && (
                        <span
                          className="sol-fin-coverage-badge"
                          aria-label={t.t('guardia.tipo.cobertura')}
                        >
                          {t.t('fin.coverageBadge')}
                        </span>
                      )}
                      <span className="sol-fin-shift-detail-text">
                        {t.t(`jornada.${g.jornada}`)} {g.start.slice(0, 2)}–{g.end.slice(0, 2)}
                      </span>
                      <span className="sol-fin-daytype">{dayTypeLabel}</span>
                    </span>
                  </span>
                  <span
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-end',
                      gap: 2,
                      flexShrink: 0,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <b style={{ fontFamily: DISPLAY, fontSize: 15 }}>{t.money(g.amount)}</b>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        color: isDone ? 'var(--ok-ink)' : 'var(--muted)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      {locked && (
                        <Svg size={10} sw={2.8}>
                          {PATH.lock}
                        </Svg>
                      )}
                      {statusLabel}
                    </span>
                  </span>
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
    </>
  );

  const toastsEl = (
    <>
      {pdfStatus.kind !== 'idle' && (
        <div role="status" aria-live="polite" className="sol-undo-toast">
          <span>
            {pdfStatus.kind === 'busy'
              ? t.t('pdf.generating')
              : pdfStatus.kind === 'done'
                ? t.t('pdf.ready', { name: pdfStatus.name })
                : t.t('pdf.error')}
          </span>
        </div>
      )}
      {paidError && (
        <div role="alert" className="sol-undo-toast">
          <span>{t.t('fin.paidError')}</span>
        </div>
      )}
      {toastBatch && (
        <div role="status" aria-live="polite" className="sol-undo-toast">
          <span>{t.t('fin.paidToast', { inst: toastBatch.instName })}</span>
          <button type="button" className="sol-undo-btn" onClick={() => void handleUndoPaid()}>
            {t.t('cal.undo')}
          </button>
        </div>
      )}
    </>
  );

  const billingAlerts = (
    <BillingAlertBanner
      t={t}
      notices={notices}
      desktop={desktop}
      institutionName={(id) => institutionsById.get(id)?.name}
      onOpenBatch={(batchKey) => onNavigate('lote', { batchKey })}
      onViewBilling={showBillingList}
    />
  );

  if (desktop) {
    const recalcInstIds = [
      ...new Set(batches.filter((b) => b.period === periodFilter).map((b) => b.institutionId)),
    ];
    return (
      <>
        <FinanzasDesktop
          t={t}
          activeLens={activeLens}
          periodFilter={periodFilter}
          periodMenu={periodMenuEl}
          kpi={kpi}
          periodStats={periodStats}
          billingAlerts={billingAlerts}
          billingListHeading={billingListHeading}
          batches={batches}
          visibleBatches={visibleBatches}
          upcomingBatches={upcomingBatches}
          institutionsById={institutionsById}
          formatBatchMeta={formatBatchMeta}
          monthOnlyLabel={monthOnlyLabel}
          statusPillLabel={statusPillLabel}
          onSwitchLens={(lens) => onNavigate(lens)}
          onOpenLote={(batchKey) => onNavigate('lote', { batchKey })}
          onMarkPaid={(b) => void handleMarkPaid(b)}
          onExportCsv={openCsv}
          onDownloadPdf={(b) => void generatePdf(b.institutionId, b.period)}
          onStartGuardia={() => onNavigate('registro')}
          guardiasContent={guardiasContentEl}
          onRecalculacao={
            recalcInstIds.length === 0
              ? undefined
              : () => {
                  if (recalcInstIds.length === 1) {
                    onNavigate('recalculacao', {
                      institutionId: recalcInstIds[0],
                      period: periodFilter,
                    });
                  } else {
                    setShowRecalcInstSelector(true);
                  }
                }
          }
        />
        {csvSheet}
        <div className="sol-csv-toast">{csvFeedback}</div>
        {toastsEl}
        {recalcInstSelector}
      </>
    );
  }

  return (
    <div
      style={{
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
      }}
    >
      <header
        style={{ padding: '20px 20px 0px', display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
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
            {t.t('fin.title')}
          </h1>
          <NoticeBell />
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div
            role="tablist"
            aria-label={t.t('fin.title')}
            style={{ display: 'flex', padding: 4, borderRadius: 22, background: 'var(--soft)' }}
          >
            {(['finanzas', 'guardias'] as const).map((lens) => (
              <button
                key={lens}
                type="button"
                role="tab"
                aria-selected={activeLens === lens}
                onClick={() => onNavigate(lens)}
                style={tab(activeLens === lens)}
              >
                {t.t(lens === 'finanzas' ? 'fin.tabFinanzas' : 'fin.tabGuardias')}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
            {periodMenuEl}
            {recalcButton}
            <button
              type="button"
              className="sol-csv-trigger"
              onClick={openCsv}
              aria-label={t.t('exportCsv.openAction')}
              title={t.t('exportCsv.openAction')}
            >
              <SolIcon name="download" size={18} sw={2.1} />
            </button>
          </div>
        </div>
      </header>

      {activeLens === 'finanzas' ? (
        batches.length === 0 ? (
          <SolEmptyState
            art={
              <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
                <circle cx="75" cy="75" r="56" fill="none" stroke="var(--soft)" strokeWidth="22" />
                <circle
                  cx="75"
                  cy="75"
                  r="56"
                  fill="none"
                  stroke="var(--line)"
                  strokeWidth="22"
                  strokeDasharray="4 10"
                />
                <text
                  x="75"
                  y="84"
                  textAnchor="middle"
                  fontFamily="Bricolage Grotesque"
                  fontWeight="800"
                  fontSize="30"
                  fill="var(--dashed)"
                >
                  {t.money(0)}
                </text>
              </svg>
            }
            title={t.t('empty.finTitle')}
            body={t.t('empty.finBody')}
            action={t.t('empty.loadGuardia')}
            onAction={() => onNavigate('registro', { date: today })}
          />
        ) : (
          <>
            <section
              aria-label={`${t.t('fin.generado')} ${formatPeriodButtonLabel(periodFilter)}`}
              style={{
                margin: '16px 16px 0px',
                padding: 18,
                borderRadius: 28,
                background: 'var(--cell)',
                display: 'flex',
                // On the narrowest phones long amounts go below the circle instead of out of the card.
                flexWrap: 'wrap',
                justifyContent: 'safe center',
                gap: 18,
                alignItems: 'center',
                boxShadow: '0 1px 0 var(--track)',
              }}
            >
              <div style={{ position: 'relative', width: 118, height: 118, flexShrink: 0 }}>
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: '50%',
                    background:
                      kpi.total > 0
                        ? `conic-gradient(var(--ok) 0deg ${deg}deg, #FF7A1A ${deg}deg 360deg)`
                        : 'conic-gradient(var(--track) 0deg 360deg)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 16,
                    borderRadius: '50%',
                    background: 'var(--cell)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span
                    style={{ fontFamily: DISPLAY, fontSize: 26, fontWeight: 800, lineHeight: 1 }}
                  >
                    {kpi.pct}%
                  </span>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)' }}>
                    {t.t('cal.pctCobrado')}
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: '1 0 auto' }}>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={eyebrow}>{t.t('fin.generado')}</span>
                  <span
                    style={{
                      fontFamily: DISPLAY,
                      fontSize: 25,
                      fontWeight: 800,
                      letterSpacing: -0.6,
                    }}
                  >
                    {t.money(kpi.total)}
                  </span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {(
                    [
                      ['var(--ok)', t.t('cal.cobrado'), kpi.collected],
                      ['#FF7A1A', t.t('cal.pendiente'), kpi.pending],
                    ] as const
                  ).map(([color, label, amount]) => (
                    <span
                      key={label}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                    >
                      <span
                        style={{ width: 9, height: 9, borderRadius: '50%', background: color }}
                      />
                      {label}
                      <b style={{ marginLeft: 'auto', paddingLeft: 8 }}>{t.money(amount)}</b>
                    </span>
                  ))}
                </div>
              </div>
            </section>

            {kpi.rateWarning && kpi.rateWarning.hasWarning && (
              <SolAmberNotice style={{ margin: '12px 16px 0px' }}>
                {t.t('fin.rateWarning', {
                  tipoDia: t.t(`tipoDia.${kpi.rateWarning.tipoDia}`),
                  rate: t.money(kpi.rateWarning.rate),
                  baseRate: t.money(kpi.rateWarning.baseRate),
                  ratio: kpi.rateWarning.maxRatio.toFixed(1),
                })}
              </SolAmberNotice>
            )}

            {billingAlerts}

            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                padding: '18px 20px 8px',
              }}
            >
              <h2
                ref={billingListHeading}
                tabIndex={-1}
                style={{ margin: 0, fontFamily: DISPLAY, fontSize: 19, fontWeight: 800 }}
              >
                {t.t('fin.batchesHeading')}
              </h2>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                {visibleBatches.length === 1
                  ? t.t('fin.batchesCountOne')
                  : t.t('fin.batchesCountMany', { count: visibleBatches.length })}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0px 16px' }}>
              {visibleBatches.length === 0 && (
                <section
                  style={{
                    padding: '14px 16px',
                    borderRadius: 22,
                    background: 'var(--cell)',
                    fontSize: 13,
                    fontWeight: 600,
                    color: 'var(--muted)',
                  }}
                >
                  {t.t('fin.emptyBatches')}
                </section>
              )}
              {visibleBatches.map((b) => {
                const inst = institutionsById.get(b.institutionId);
                const locked = b.status === 'cobrado';
                return (
                  <article
                    key={b.key}
                    style={{
                      padding: '14px 14px 14px 16px',
                      borderRadius: 22,
                      background: locked ? 'var(--card-muted)' : 'var(--cell)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 13.5,
                          fontWeight: 800,
                        }}
                      >
                        <span
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: '50%',
                            background: inst?.color ?? '#3E3A4D',
                            flexShrink: 0,
                          }}
                        />
                        {abbrevName(inst?.name ?? t.t('inst.deletedName'))}
                        <span
                          style={{ fontWeight: 600, color: 'var(--muted)', whiteSpace: 'nowrap' }}
                        >
                          · {monthOnlyLabel(b.period)}
                        </span>
                      </span>
                      <StatusChip status={b.status} label={statusPillLabel(b.status)} />
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'space-between',
                      }}
                    >
                      <a
                        href="#/lote"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate('lote', { batchKey: b.key });
                        }}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          textDecoration: 'none',
                          color: 'var(--ink)',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: DISPLAY,
                            fontSize: 22,
                            fontWeight: 800,
                            letterSpacing: -0.4,
                          }}
                        >
                          {t.money(b.total)}
                        </span>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: 'var(--muted)',
                            textDecoration: 'underline',
                          }}
                        >
                          {formatBatchMeta(b)}
                        </span>
                      </a>
                      {!locked && (
                        <button
                          type="button"
                          onClick={() => void handleMarkPaid(b)}
                          style={{
                            height: 36,
                            padding: '0px 12px',
                            borderRadius: 18,
                            border: '1.5px solid var(--ink)',
                            background: 'transparent',
                            color: 'var(--ink)',
                            font: '800 12px Manrope, sans-serif',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <Svg size={14} sw={2.6}>
                            {PATH.check}
                          </Svg>
                          {t.t('fin.markPaid')}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )
      ) : (
        guardiasContentEl
      )}

      {csvSheet}
      <div className="sol-csv-toast">{csvFeedback}</div>
      {toastsEl}
      {recalcInstSelector}
    </div>
  );
}
