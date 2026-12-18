import {
  addDays,
  conflictsFor,
  crossesMidnight,
  dayOfWeek,
  findPricingInstitution,
  isHHMM,
  parseMoney,
  preview,
  rateSource,
  split24,
  toMinutes,
  detectRestStreaks,
  type Amount,
  type ConflictReport,
  type CurrencyFormat,
  type Guardia,
  type HHMM,
  type HolidayOverride,
  type Institution,
  type IsoDate,
  type Jornada,
  type Preview,
  type RatingContext,
  type RestAlertStreak,
  type ShiftTimes,
  type TipoDia,
} from '@sun/core';

export type BlockMode = 'diurna' | 'nocturna' | '24h';

export interface RegistroEvaluation {
  validTimes: boolean;
  shifts: ShiftTimes[];
  previews: Preview[];
  totalSuggested: Amount;
  conflicts: ConflictReport<Guardia>;
  /** Non-blocking warnings including the selected candidate dates. */
  restAlerts: RestAlertStreak[];
  inheritsFrom: { jornada: Jornada; tipoDia: TipoDia } | null;
}

export function simulateRegistroRestAlerts({
  existingGuardias,
  candidateShifts,
  editingId,
}: {
  existingGuardias: readonly Guardia[];
  candidateShifts: readonly ShiftTimes[];
  editingId?: string;
}): RestAlertStreak[] {
  return detectRestStreaks([...existingGuardias, ...candidateShifts], {
    excludeIds: editingId ? [editingId] : undefined,
  }).filter((streak) => streak.count > streak.guardiaIds.length);
}

export function matchesSavedGuardiaTariff(
  guardia: Guardia,
  shift: ShiftTimes & { institutionId: string; institucionOriginalId: string | null },
): boolean {
  return (
    shift.institutionId === guardia.institutionId &&
    shift.institucionOriginalId === (guardia.institucionOriginalId ?? null) &&
    shift.date === guardia.date &&
    shift.start === guardia.start &&
    shift.end === guardia.end &&
    (shift.bonificacion ?? 0) === (guardia.bonificacion ?? 0) &&
    (shift.holidayOverride ?? null) === (guardia.holidayOverride ?? null)
  );
}

export function weekStripFor(date: IsoDate): IsoDate[] {
  const sunday = addDays(date, -dayOfWeek(date));
  return Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
}

export function shiftWeek(anchorDate: IsoDate, deltaWeeks: number): IsoDate {
  return addDays(anchorDate, deltaWeeks * 7);
}

/** Resolves a horizontal pointer/touch swipe (-1 previous week, 1 next week, 0 no swipe). */
export function resolveWeekSwipe(dx: number, dy: number, threshold = 40): -1 | 0 | 1 {
  if (Math.abs(dx) < threshold || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/** Computes next focused date and week delta (-1/0/1) for ArrowLeft/ArrowRight navigation. */
export function arrowStepInWeek(
  date: IsoDate,
  indexInWeek: number,
  key: 'ArrowLeft' | 'ArrowRight',
): { nextDate: IsoDate; weekDelta: -1 | 0 | 1 } {
  const delta = key === 'ArrowLeft' ? -1 : 1;
  const nextIndex = indexInWeek + delta;
  return {
    nextDate: addDays(date, delta),
    weekDelta: nextIndex < 0 ? -1 : nextIndex > 6 ? 1 : 0,
  };
}

/** Parses whole non-negative minor-unit integers, rejecting decimal or negative entries. */
export function parseWholeAmount(input: string, currency: CurrencyFormat): Amount | null {
  const trimmed = input.trim().replace(currency.symbol, '').replace(/\s/g, '');
  if (!trimmed || trimmed.startsWith('-')) return null;
  if (currency.decimals === 0) {
    const sep = currency.thousandsSeparator;
    if (trimmed.includes(sep)) {
      const groups = trimmed.split(sep);
      if (
        groups.length < 2 ||
        !/^\d{1,3}$/.test(groups[0] ?? '') ||
        groups.slice(1).some((g) => !/^\d{3}$/.test(g))
      ) {
        return null;
      }
    }
  }
  const parsed = parseMoney(input, currency);
  if (parsed === null || parsed < 0 || !Number.isSafeInteger(parsed)) return null;
  if (currency.decimals > 0 && parsed % 10 ** currency.decimals !== 0) return null;
  return parsed;
}

export function toggleDateSelection(selected: readonly IsoDate[], date: IsoDate): IsoDate[] {
  const next = new Set(selected);
  if (next.has(date)) next.delete(date);
  else next.add(date);
  return [...next].sort();
}

export function registroManualAmount(
  mode: BlockMode,
  text: string | null,
  currency: CurrencyFormat,
): { status: 'automatic' | 'invalid'; amount: null } | { status: 'manual'; amount: Amount } {
  if (mode === '24h' || text === null) return { status: 'automatic', amount: null };
  const amount = parseWholeAmount(text, currency);
  return amount === null ? { status: 'invalid', amount: null } : { status: 'manual', amount };
}

export function holidayResetNoticeForSelection(
  wasVisible: boolean,
  dateCount: number,
  holidayOverride: HolidayOverride | null,
): boolean {
  return dateCount > 0 && (wasVisible || (dateCount > 1 && holidayOverride !== null));
}

export function weekHeadingFor(
  weekDates: readonly IsoDate[],
  referenceDate: IsoDate,
  formatPart: (date: IsoDate, opts: Intl.DateTimeFormatOptions) => string,
): string {
  const first = weekDates[0];
  const last = weekDates[weekDates.length - 1];
  if (!first || !last) return '';
  const firstYear = first.slice(0, 4);
  const lastYear = last.slice(0, 4);
  const refYear = referenceDate.slice(0, 4);
  if (first.slice(0, 7) === last.slice(0, 7)) {
    const m = formatPart(first, { month: 'long' }).replace('.', '');
    return (firstYear === refYear ? m : `${m} ${firstYear}`).toUpperCase();
  }
  const m1 = formatPart(first, { month: 'short' }).replace('.', '');
  const m2 = formatPart(last, { month: 'short' }).replace('.', '');
  if (firstYear !== lastYear) {
    return `${m1} ${firstYear} – ${m2} ${lastYear}`.toUpperCase();
  }
  return (firstYear === refYear ? `${m1} – ${m2}` : `${m1} – ${m2} ${firstYear}`).toUpperCase();
}

export function dialGradient(
  blockMode: BlockMode,
  start: HHMM,
  end: HHMM,
  color: string,
  track: string,
): {
  gradient: string;
  activeAngles: { top: boolean; right: boolean; bottom: boolean; left: boolean };
} {
  if (blockMode === '24h') {
    return {
      gradient: `conic-gradient(${color} 0deg 360deg)`,
      activeAngles: { top: true, right: true, bottom: true, left: true },
    };
  }
  if (!isHHMM(start) || !isHHMM(end)) {
    return {
      gradient: `conic-gradient(${track} 0deg 360deg)`,
      activeAngles: { top: false, right: false, bottom: false, left: false },
    };
  }
  const sDeg = (toMinutes(start) / 1440) * 360;
  const eDeg = (toMinutes(end) / 1440) * 360;
  const wraps = crossesMidnight(start, end);
  const inArc = (deg: number) => (wraps ? deg < eDeg || deg >= sDeg : deg >= sDeg && deg < eDeg);
  const gradient = wraps
    ? `conic-gradient(${color} 0deg ${eDeg}deg, ${track} ${eDeg}deg ${sDeg}deg, ${color} ${sDeg}deg 360deg)`
    : `conic-gradient(${track} 0deg ${sDeg}deg, ${color} ${sDeg}deg ${eDeg}deg, ${track} ${eDeg}deg 360deg)`;

  return {
    gradient,
    activeAngles: {
      top: inArc(0),
      right: inArc(90),
      bottom: inArc(180),
      left: inArc(270),
    },
  };
}

function mergeConflicts(reports: ConflictReport<Guardia>[]): ConflictReport<Guardia> {
  const overlapsMap = new Map<string, Guardia>();
  const sameDayMap = new Map<string, Guardia>();
  for (const r of reports) {
    for (const g of r.overlaps) overlapsMap.set(g.id, g);
    for (const g of r.sameDay) sameDayMap.set(g.id, g);
  }
  for (const id of overlapsMap.keys()) sameDayMap.delete(id);
  const overlaps = [...overlapsMap.values()];
  const sameDay = [...sameDayMap.values()];
  const level = overlaps.length ? 'overlap' : sameDay.length ? 'sameDay' : 'free';
  return { level, overlaps, sameDay };
}

export function evaluateRegistro({
  institution,
  institutions,
  institucionOriginalId,
  date,
  dates,
  blockMode,
  start,
  end,
  startWith24,
  bonificacion,
  holidayOverride,
  ctx,
  existingGuardias,
  editingId,
}: {
  institution: Institution;
  institutions?: readonly Institution[];
  institucionOriginalId?: string | null;
  date: IsoDate;
  dates?: readonly IsoDate[];
  blockMode: BlockMode;
  start: HHMM;
  end: HHMM;
  startWith24: Jornada;
  bonificacion?: Amount | null;
  holidayOverride?: HolidayOverride | null;
  ctx: RatingContext;
  existingGuardias: readonly Guardia[];
  editingId?: string;
}): RegistroEvaluation {
  const activeDates = dates !== undefined ? [...new Set(dates)].sort() : [date];
  const pricingInstitution =
    findPricingInstitution(institution, institutions ?? [institution], institucionOriginalId) ??
    institution;
  const safeBonus =
    bonificacion !== undefined &&
    bonificacion !== null &&
    Number.isSafeInteger(bonificacion) &&
    bonificacion >= 0
      ? bonificacion
      : 0;

  if (activeDates.length === 0) {
    return {
      validTimes: blockMode === '24h' || (isHHMM(start) && isHHMM(end)),
      shifts: [],
      previews: [],
      totalSuggested: 0,
      conflicts: { level: 'free', overlaps: [], sameDay: [] },
      restAlerts: [],
      inheritsFrom: null,
    };
  }

  if (blockMode === '24h') {
    const shifts = activeDates.flatMap((d) =>
      split24(d, institution.times, startWith24).map((s) => ({
        ...s,
        bonificacion: safeBonus,
        holidayOverride: activeDates.length === 1 && s.date === d ? holidayOverride : null,
      })),
    );
    const previews = shifts.map((s) => preview(pricingInstitution.rates, s, ctx));
    const totalSuggested = previews.reduce((sum, p) => sum + p.suggestedAmount, 0);
    const reports = shifts.map((s) => conflictsFor({ id: editingId, ...s }, existingGuardias));
    return {
      validTimes: true,
      shifts,
      previews,
      totalSuggested,
      conflicts: mergeConflicts(reports),
      restAlerts: simulateRegistroRestAlerts({
        existingGuardias,
        candidateShifts: shifts,
        editingId,
      }),
      inheritsFrom: null,
    };
  }

  if (!isHHMM(start) || !isHHMM(end)) {
    return {
      validTimes: false,
      shifts: [],
      previews: [],
      totalSuggested: 0,
      conflicts: { level: 'free', overlaps: [], sameDay: [] },
      restAlerts: [],
      inheritsFrom: null,
    };
  }

  const shifts: ShiftTimes[] = activeDates.map((d) => ({
    date: d,
    start,
    end,
    bonificacion: safeBonus,
    holidayOverride: activeDates.length === 1 ? holidayOverride : null,
  }));
  const previews = shifts.map((s) => preview(pricingInstitution.rates, s, ctx));
  const totalSuggested = previews.reduce((sum, p) => sum + p.suggestedAmount, 0);
  const reports = shifts.map((s) => conflictsFor({ id: editingId, ...s }, existingGuardias));
  const firstPreview = previews[0]!;
  const src = rateSource(pricingInstitution.rates, firstPreview.jornada, firstPreview.tipoDia);
  const inheritsFrom =
    previews.length === 1 &&
    (src.jornada !== firstPreview.jornada || src.tipoDia !== firstPreview.tipoDia)
      ? src
      : null;

  return {
    validTimes: true,
    shifts,
    previews,
    totalSuggested,
    conflicts: mergeConflicts(reports),
    restAlerts: simulateRegistroRestAlerts({
      existingGuardias,
      candidateShifts: shifts,
      editingId,
    }),
    inheritsFrom,
  };
}
