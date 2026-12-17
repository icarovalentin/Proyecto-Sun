import {
  pad2,
  periodOf,
  sumAmounts,
  type Amount,
  type Batch,
  type Guardia,
  type Institution,
  type IsoDate,
  type Period,
  type TipoDia,
  checkMonthRateWarning,
} from '@sun/core';

export type ResumenScope =
  { kind: 'year'; year: string } | { kind: 'month'; period: Period } | { kind: 'all' };

export interface SunRay {
  monthIndex: number;
  period: Period;
  letter: string;
  deg: number;
  neg: number;
  height: number;
  pendingHeight: number;
  labelBottom: number;
  total: Amount;
  collected: Amount;
  pending: Amount;
  isProjected: boolean;
  isEmpty: boolean;
}

export interface InstitutionShare {
  institutionId: string;
  name: string;
  color: string;
  amount: Amount;
  count: number;
  hours: number;
  pct: number;
}

export interface DayTypeSummary {
  tipoDia: TipoDia;
  count: number;
  hours: number;
  amount: Amount;
}

export interface TopInstitution {
  institutionId: string;
  name: string;
  count: number;
  amount: Amount;
}

/** Small, scope-aware statistics used by the Resumen cards. */
export interface ResumenStatistics {
  /** Rounded percentage of scoped guardias whose jornada is nocturna. */
  nocturnaPct: number;
  nocturnaCount: number;
  /** Most frequent institution, or null when the scope has no live guardias. */
  topInstitution: TopInstitution | null;
  /** Number of scoped guardias whose stored tipoDia is feriado. */
  holidayGuardias: number;
}

export interface MonthRateWarning {
  institutionId: string;
  institutionName: string;
  period: Period;
  maxRatio: number;
  tipoDia: string;
  rate: Amount;
  baseRate: Amount;
}

export interface ResumenSnapshot {
  sunYear: string;
  generated: Amount;
  collected: Amount;
  pending: Amount;
  guardiasCount: number;
  hoursWorked: number;
  dayHours: number;
  nightHours: number;
  dayPct: number;
  rays: SunRay[];
  byInstitution: InstitutionShare[];
  byDayType: DayTypeSummary[];
  statistics: ResumenStatistics;
  monthRateWarnings: MonthRateWarning[];
}

export type RevenueGoalStatus = 'empty' | 'progress' | 'reached';

export interface RevenueGoalSnapshot {
  period: Period;
  generated: Amount;
  goal: Amount | null;
  percent: number;
  barPercent: number;
  status: RevenueGoalStatus;
}

/**
 * Selects the month represented by the editable monthly goal. A year or all-time
 * summary always compares against the current month so the goal remains monthly.
 */
export function computeRevenueGoal({
  goal,
  scope,
  guardias,
  today,
}: {
  goal: Amount | null | undefined;
  scope: ResumenScope;
  guardias: readonly Guardia[];
  today: IsoDate;
}): RevenueGoalSnapshot {
  const period = scope.kind === 'month' ? scope.period : periodOf(today);
  const generated = sumAmounts(
    guardias.filter((g) => !g.deletedAt && periodOf(g.date) === period).map((g) => g.amount),
  );
  const validGoal =
    typeof goal === 'number' && Number.isSafeInteger(goal) && goal > 0 ? goal : null;
  const rawPercent = validGoal ? (generated / validGoal) * 100 : 0;
  const percent = validGoal ? Math.round(rawPercent) : 0;
  return {
    period,
    generated,
    goal: validGoal,
    percent,
    barPercent: Math.min(100, Math.max(0, rawPercent)),
    status: validGoal === null ? 'empty' : generated >= validGoal ? 'reached' : 'progress',
  };
}

const RAY_INNER_RADIUS = 44;
const RAY_MAX_HEIGHT = 74;
const RAY_MIN_ACTIVE_HEIGHT = 20;
const RAY_EMPTY_HEIGHT = 12;
const FIGURE_HALF = 150;

/** Lists distinct years across guardias plus the current year, newest first. */
export function availableYears(guardias: readonly Guardia[], today: IsoDate): string[] {
  const set = new Set<string>([today.slice(0, 4)]);
  for (const g of guardias) {
    if (!g.deletedAt) set.add(g.date.slice(0, 4));
  }
  return [...set].sort((a, b) => b.localeCompare(a));
}

function monthInitial(monthIndex: number, locale: string): string {
  const month = pad2(monthIndex + 1);
  return new Intl.DateTimeFormat(locale, { month: 'narrow', timeZone: 'UTC' })
    .format(new Date(`2026-${month}-15T12:00:00Z`))
    .replace(/[.,]/g, '')
    .trim()
    .toUpperCase();
}

/**
 * Pure aggregation engine for Resumen (AResumen.dc.html / F1-5).
 * Ensures every total reconciles exactly with live guardias and batches.
 */
export function computeResumen({
  scope,
  guardias,
  batches,
  institutions,
  today,
  locale,
}: {
  scope: ResumenScope;
  guardias: readonly Guardia[];
  batches: readonly Batch[];
  institutions: readonly Institution[];
  today: IsoDate;
  locale: string;
}): ResumenSnapshot {
  const liveGuardias = guardias.filter((g) => !g.deletedAt);
  const currentPeriod = periodOf(today);

  const inScopeGuardia = (g: Guardia) => {
    if (scope.kind === 'all') return true;
    if (scope.kind === 'year') return g.date.startsWith(scope.year);
    return periodOf(g.date) === scope.period;
  };
  const inScopeBatch = (b: Batch) => {
    if (scope.kind === 'all') return true;
    if (scope.kind === 'year') return b.period.startsWith(scope.year);
    return b.period === scope.period;
  };

  const scopedGuardias = liveGuardias.filter(inScopeGuardia);
  const scopedBatches = batches.filter(inScopeBatch);

  const generated = sumAmounts(scopedGuardias.map((g) => g.amount));
  const collected = sumAmounts(
    scopedBatches.filter((b) => b.status === 'cobrado').map((b) => b.received ?? b.total),
  );
  const pending = sumAmounts(
    scopedBatches.filter((b) => b.status !== 'cobrado').map((b) => b.total),
  );

  const hoursWorked = scopedGuardias.reduce((sum, g) => sum + g.hours, 0);
  const dayHours = scopedGuardias
    .filter((g) => g.jornada === 'diurna')
    .reduce((sum, g) => sum + g.hours, 0);
  const nightHours = Math.max(0, hoursWorked - dayHours);
  const dayPct = hoursWorked > 0 ? Math.round((dayHours / hoursWorked) * 100) : 0;

  // Radial 12-month Sol del año for the focused year
  const sunYear =
    scope.kind === 'year'
      ? scope.year
      : scope.kind === 'month'
        ? scope.period.slice(0, 4)
        : today.slice(0, 4);

  const monthMetrics = Array.from({ length: 12 }, (_, idx) => {
    const period: Period = `${sunYear}-${pad2(idx + 1)}`;
    const monthBatches = batches.filter((b) => b.period === period);
    const monthGuardias = liveGuardias.filter((g) => periodOf(g.date) === period);
    const total = sumAmounts(monthGuardias.map((g) => g.amount));
    const col = sumAmounts(
      monthBatches.filter((b) => b.status === 'cobrado').map((b) => b.received ?? b.total),
    );
    const pend = sumAmounts(monthBatches.filter((b) => b.status !== 'cobrado').map((b) => b.total));
    const isProjected =
      total > 0 &&
      col === 0 &&
      (period > currentPeriod ||
        (period === currentPeriod && monthGuardias.some((g) => g.date >= today)));
    return { idx, period, total, col, pend, isProjected };
  });

  const maxTotal = Math.max(0, ...monthMetrics.map((m) => m.total));

  const rays: SunRay[] = monthMetrics.map((m) => {
    const isEmpty = m.total === 0;
    const height = isEmpty
      ? RAY_EMPTY_HEIGHT
      : Math.max(
          RAY_MIN_ACTIVE_HEIGHT,
          Math.round((m.total / Math.max(1, maxTotal)) * RAY_MAX_HEIGHT),
        );
    const pendingHeight =
      isEmpty || m.isProjected || m.total === 0 ? 0 : Math.round((m.pend / m.total) * height);
    const deg = m.idx * 30;
    return {
      monthIndex: m.idx,
      period: m.period,
      letter: monthInitial(m.idx, locale),
      deg,
      neg: -deg,
      height,
      pendingHeight,
      labelBottom: FIGURE_HALF + RAY_INNER_RADIUS + height + 4,
      total: m.total,
      collected: m.col,
      pending: m.pend,
      isProjected: m.isProjected,
      isEmpty,
    };
  });

  // Institution share sorted largest-first
  const instMap = new Map(institutions.map((i) => [i.id, i]));
  const byInstAgg = new Map<string, { amount: Amount; count: number; hours: number }>();
  for (const g of scopedGuardias) {
    const prev = byInstAgg.get(g.institutionId) ?? { amount: 0, count: 0, hours: 0 };
    byInstAgg.set(g.institutionId, {
      amount: prev.amount + g.amount,
      count: prev.count + 1,
      hours: prev.hours + g.hours,
    });
  }

  const byInstitution: InstitutionShare[] = [...byInstAgg.entries()]
    .map(([institutionId, agg]) => {
      const inst = instMap.get(institutionId);
      return {
        institutionId,
        name: inst?.name ?? institutionId,
        color: inst?.color ?? '#3E3A4D',
        amount: agg.amount,
        count: agg.count,
        hours: agg.hours,
        pct: generated > 0 ? Math.round((agg.amount / generated) * 100) : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));

  const topInstitution =
    byInstitution
      .slice()
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.amount - a.amount ||
          a.name.localeCompare(b.name, 'en-US') ||
          a.institutionId.localeCompare(b.institutionId, 'en-US'),
      )[0] ?? null;
  const nocturnaCount = scopedGuardias.filter((g) => g.jornada === 'nocturna').length;
  const statistics: ResumenStatistics = {
    nocturnaCount,
    nocturnaPct:
      scopedGuardias.length > 0 ? Math.round((nocturnaCount / scopedGuardias.length) * 100) : 0,
    topInstitution: topInstitution
      ? {
          institutionId: topInstitution.institutionId,
          name: topInstitution.name,
          count: topInstitution.count,
          amount: topInstitution.amount,
        }
      : null,
    holidayGuardias: scopedGuardias.filter((g) => g.tipoDia === 'feriado').length,
  };

  // Day-type reconciliation helper
  const tipos: readonly TipoDia[] = ['semana', 'finde', 'feriado'];
  const byDayType: DayTypeSummary[] = tipos.map((tipoDia) => {
    const list = scopedGuardias.filter((g) => g.tipoDia === tipoDia);
    return {
      tipoDia,
      count: list.length,
      hours: list.reduce((h, g) => h + g.hours, 0),
      amount: sumAmounts(list.map((g) => g.amount)),
    };
  });

  // Month rate warnings for warning chips
  const monthRateWarnings: MonthRateWarning[] = [];
  if (scope.kind === 'month' || scope.kind === 'all') {
    const periodsToCheck =
      scope.kind === 'month' ? [scope.period] : monthMetrics.map((m) => m.period);
    for (const period of periodsToCheck) {
      for (const inst of institutions) {
        const warning = checkMonthRateWarning(inst.rates, liveGuardias, inst.id, period);
        if (warning) {
          monthRateWarnings.push({
            institutionId: inst.id,
            institutionName: inst.name,
            period,
            maxRatio: warning.maxRatio,
            tipoDia: warning.tipoDia,
            rate: warning.rate,
            baseRate: warning.baseRate,
          });
        }
      }
    }
  }

  return {
    sunYear,
    generated,
    collected,
    pending,
    guardiasCount: scopedGuardias.length,
    hoursWorked,
    dayHours,
    nightHours,
    dayPct,
    rays,
    byInstitution,
    byDayType,
    statistics,
    monthRateWarnings,
  };
}
