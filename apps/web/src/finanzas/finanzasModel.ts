import {
  dayOfWeek,
  daysBetween,
  overdueDebt,
  periodOf,
  sumAmounts,
  type Amount,
  type Batch,
  type Guardia,
  type Institution,
  type IsoDate,
  type Period,
  checkMonthRateWarning,
} from '@sun/core';
import { daysInMonth } from '../calendar/calendarModel';

export type PeriodFilter = Period | 'all';

export interface MonthRateWarning {
  hasWarning: boolean;
  maxRatio: number;
  tipoDia: string;
  rate: Amount;
  baseRate: Amount;
}

export interface FinancePeriodSummary {
  total: Amount;
  collected: Amount;
  pending: Amount;
  pct: number;
  rateWarning?: MonthRateWarning;
}

export interface OverdueSummary {
  count: number;
  maxDaysOverdue: number;
  total: Amount;
  firstBatch: Batch | null;
}

export type BillingNoticeKind = 'overdue' | 'dueSoon';

export interface BillingNotice {
  batchKey: string;
  institutionId: string;
  period: Period;
  dueDate: IsoDate;
  total: Amount;
  kind: BillingNoticeKind;
  /** Calendar days overdue or until due, according to `kind`. */
  days: number;
}

export interface BatchBreakdown {
  diurnaCount: number;
  nocturnaCount: number;
  diurnaAmount: Amount;
  nocturnaAmount: Amount;
  diurnaPct: number;
}

export interface WeekGroup {
  key: string;
  label: string;
  guardias: Guardia[];
}

const STATUS_ORDER: Record<Batch['status'], number> = {
  atrasado: 0,
  pendiente: 1,
  cobrado: 2,
};

/** Lists all billing periods found across guardias and batches plus current period, newest first. */
export function availablePeriods(
  guardias: readonly Guardia[],
  batches: readonly Batch[],
  currentPeriod: Period,
): Period[] {
  const set = new Set<Period>([currentPeriod]);
  for (const g of guardias) {
    if (!g.deletedAt) set.add(periodOf(g.date));
  }
  for (const b of batches) set.add(b.period);
  return [...set].sort((a, b) => b.localeCompare(a));
}

/** Picks the most relevant initial period for Guardias & Finanzas (preferring active/open period). */
export function defaultFinancePeriod(
  batches: readonly Batch[],
  today: IsoDate,
  lens: 'finanzas' | 'guardias' = 'guardias',
): PeriodFilter {
  const current = periodOf(today);
  // Finanzas opens on the last closed month (its batches are the ones due now), as in 04-guardias-finanzas.
  if (lens === 'finanzas') {
    const [y, m] = current.split('-').map(Number) as [number, number];
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    if (batches.some((b) => b.period === prev)) return prev;
  }
  if (batches.some((b) => b.period === current)) return current;
  return batches[0]?.period ?? current;
}

/** Computes KPI totals (Generado, Cobrado, Pendiente, %) for the chosen period filter. */
export function summarizeFinancePeriod(
  batches: readonly Batch[],
  periodFilter: PeriodFilter,
  guardias?: readonly Guardia[],
  institutions?: readonly Institution[],
): FinancePeriodSummary {
  const inScope =
    periodFilter === 'all' ? batches : batches.filter((b) => b.period === periodFilter);
  const total = sumAmounts(inScope.map((b) => b.total));
  const collected = sumAmounts(
    inScope.filter((b) => b.status === 'cobrado').map((b) => b.received ?? b.total),
  );
  const pending = Math.max(0, total - collected);
  const pct = total > 0 ? Math.round((collected / total) * 100) : 0;

  let rateWarning: MonthRateWarning | undefined;
  if (periodFilter !== 'all' && guardias && institutions) {
    // Check all institutions in this period
    let maxRatio = 0;
    let warningTipoDia = '';
    let warningRate = 0;
    let warningBaseRate = 0;

    for (const inst of institutions) {
      const warning = checkMonthRateWarning(inst.rates, guardias, inst.id, periodFilter);
      if (warning && warning.maxRatio > maxRatio) {
        maxRatio = warning.maxRatio;
        warningTipoDia = warning.tipoDia;
        warningRate = warning.rate;
        warningBaseRate = warning.baseRate;
      }
    }

    if (maxRatio > 0) {
      rateWarning = {
        hasWarning: true,
        maxRatio,
        tipoDia: warningTipoDia,
        rate: warningRate,
        baseRate: warningBaseRate,
      };
    }
  }

  return { total, collected, pending, pct, rateWarning };
}

/**
 * Returns batches to display in "Lotes por institución" (AFinanzas.dc.html):
 * all batches in the selected period plus any overdue batches from prior months so they stay actionable.
 */
export function visibleBatchesForPeriod(
  batches: readonly Batch[],
  periodFilter: PeriodFilter,
  institutionOrder: readonly string[] = [],
): Batch[] {
  const rank = (id: string) => {
    const i = institutionOrder.indexOf(id);
    return i < 0 ? institutionOrder.length : i;
  };
  const filtered =
    periodFilter === 'all'
      ? [...batches]
      : batches.filter((b) => b.period === periodFilter || b.status === 'atrasado');
  return filtered.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      a.period.localeCompare(b.period) ||
      rank(a.institutionId) - rank(b.institutionId) ||
      a.institutionId.localeCompare(b.institutionId),
  );
}

/**
 * Guardias and hours of the chosen month: only the batches of that month, by each guardia's start
 * date. Overdue batches of other months still show in the list (visibleBatchesForPeriod), but they
 * are not counted here, so the number matches the month on screen (Questão, 24/12: November showed
 * 13 instead of 11).
 */
export function periodGuardiaStats(
  batches: readonly Batch[],
  periodFilter: PeriodFilter,
): { count: number; hours: number } {
  const inScope =
    periodFilter === 'all' ? batches : batches.filter((b) => b.period === periodFilter);
  return {
    count: inScope.reduce((acc, b) => acc + b.count, 0),
    hours: inScope.reduce((acc, b) => acc + b.hours, 0),
  };
}

/** Overdue summary across all live batches so overdue debts never hide behind a month filter. */
export function overdueSummary(batches: readonly Batch[]): OverdueSummary {
  const overdue = batches
    .filter((b) => b.status === 'atrasado')
    .sort((a, b) => b.daysOverdue - a.daysOverdue || a.period.localeCompare(b.period));
  return {
    count: overdue.length,
    maxDaysOverdue: overdue[0]?.daysOverdue ?? 0,
    total: overdueDebt(batches),
    firstBatch: overdue[0] ?? null,
  };
}

/**
 * Returns unpaid batches that are overdue or due within the next `upcomingDays` calendar days.
 * Date arithmetic stays on YYYY-MM-DD values through the core date helpers, so local time zones
 * cannot move a notice across a day boundary. Overdue notices come first, then soonest due date.
 */
export function billingNotices(
  batches: readonly Batch[],
  today: IsoDate,
  upcomingDays = 7,
): BillingNotice[] {
  const horizon = Number.isSafeInteger(upcomingDays) && upcomingDays >= 0 ? upcomingDays : 7;
  const notices: BillingNotice[] = [];

  for (const batch of batches) {
    if (batch.status === 'cobrado' || batch.cobro) continue;
    const delta = daysBetween(today, batch.dueDate);
    if (delta < 0) {
      notices.push({
        batchKey: batch.key,
        institutionId: batch.institutionId,
        period: batch.period,
        dueDate: batch.dueDate,
        total: batch.total,
        kind: 'overdue',
        days: -delta,
      });
    } else if (delta <= horizon) {
      notices.push({
        batchKey: batch.key,
        institutionId: batch.institutionId,
        period: batch.period,
        dueDate: batch.dueDate,
        total: batch.total,
        kind: 'dueSoon',
        days: delta,
      });
    }
  }

  return notices.sort(
    (a, b) =>
      Number(a.kind !== 'overdue') - Number(b.kind !== 'overdue') ||
      (a.kind === 'overdue' ? b.days - a.days : a.days - b.days) ||
      a.dueDate.localeCompare(b.dueDate) ||
      a.institutionId.localeCompare(b.institutionId) ||
      a.batchKey.localeCompare(b.batchKey),
  );
}

/** Splits a batch into diurna vs nocturna counts, totals and progress bar percentage (ALote.dc.html). */
export function batchBreakdown(batch: Batch): BatchBreakdown {
  const diurnas = batch.guardias.filter((g) => g.jornada === 'diurna');
  const nocturnas = batch.guardias.filter((g) => g.jornada === 'nocturna');
  const diurnaAmount = sumAmounts(diurnas.map((g) => g.amount));
  const nocturnaAmount = sumAmounts(nocturnas.map((g) => g.amount));
  const amountSum = diurnaAmount + nocturnaAmount;
  const diurnaPct =
    amountSum > 0
      ? Math.round((diurnaAmount / amountSum) * 1000) / 10
      : batch.count > 0
        ? Math.round((diurnas.length / batch.count) * 1000) / 10
        : 0;
  return {
    diurnaCount: diurnas.length,
    nocturnaCount: nocturnas.length,
    diurnaAmount,
    nocturnaAmount,
    diurnaPct,
  };
}

function shortMonthUpper(period: Period, locale: string): string {
  const raw = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(
    new Date(`${period}-01T12:00:00Z`),
  );
  return raw.replace(/[.,]/g, '').trim().toUpperCase();
}

/** Two-letter uppercase weekday matching AGuardias.dc.html (LU, MA, MI, JU, VI, SÁ, DO). */
export function shortWeekday2(date: IsoDate, locale: string): string {
  const raw = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );
  return raw.replace(/[.,]/g, '').trim().slice(0, 2).toUpperCase();
}

/** Compact lowercase day label matching ALote.dc.html rows (e.g. "mar 3"). */
export function shortDayLower(date: IsoDate, locale: string): string {
  const raw = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );
  const wd = raw.replace(/[.,]/g, '').trim().slice(0, 3).toLowerCase();
  const dayNum = Number(date.slice(8, 10));
  return `${wd} ${dayNum}`;
}

/** Groups guardias into Sunday–Saturday ranges clipped to each month. */
export function groupGuardiasByWeek(guardias: readonly Guardia[], locale: string): WeekGroup[] {
  const sorted = [...guardias]
    .filter((g) => !g.deletedAt)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));

  const groups: WeekGroup[] = [];
  const indexByKey = new Map<string, WeekGroup>();

  for (const g of sorted) {
    const period = periodOf(g.date);
    const totalDays = daysInMonth(period);
    const dayNum = Number(g.date.slice(8, 10));
    const offset = dayOfWeek(g.date);
    const startDay = Math.max(1, dayNum - offset);
    const endDay = Math.min(totalDays, dayNum + (6 - offset));
    const key = `${period}:${startDay}-${endDay}`;

    let group = indexByKey.get(key);
    if (!group) {
      const month = shortMonthUpper(period, locale);
      group = {
        key,
        label: `${startDay} – ${endDay} ${month}`,
        guardias: [],
      };
      indexByKey.set(key, group);
      groups.push(group);
    }
    group.guardias.push(g);
  }
  return groups;
}

/** Filters guardias for the Guardias lens by selected period and optional institution id. */
export function filterGuardias(
  guardias: readonly Guardia[],
  periodFilter: PeriodFilter,
  institutionId: string | null,
): Guardia[] {
  return guardias.filter(
    (g) =>
      !g.deletedAt &&
      (periodFilter === 'all' || periodOf(g.date) === periodFilter) &&
      (!institutionId || g.institutionId === institutionId),
  );
}
