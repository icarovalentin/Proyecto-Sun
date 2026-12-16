import { addDays, crossesMidnight, dayOfWeek, durationMinutes, toMinutes, periodOf } from './time';
import { isManualHolidayDate } from './holidays';
import type {
  Amount,
  BlockTimes,
  HHMM,
  HolidayLookup,
  HolidayOverride,
  InstitutionTimes,
  IsoDate,
  Jornada,
  Period,
  Rates,
  ShiftTimes,
  TipoDia,
} from './types';
import type { Guardia } from './schema';
import { JORNADAS, TIPOS_DIA } from './types';
import { assertAmount, roundAmount } from './money';

const DAY_START = 7 * 60; // 07:00
const NIGHT_START = 19 * 60; // 19:00

/** R1: start between 07:00 and 18:59 → diurna; any other start → nocturna. */
export function jornadaOf(start: HHMM): Jornada {
  const m = toMinutes(start);
  return m >= DAY_START && m < NIGHT_START ? 'diurna' : 'nocturna';
}

export interface DayClassification {
  tipoDia: TipoDia;
  holidayName: string | null;
}

/**
 * R4 — tipo de dia pela data de início, com corte em 2027-01-01 (decisão do usuário 16/12/2026):
 * - Até 2026-12-31: regra anterior — detecção automática pelo calendário (feriado > finde > semana),
 *   respeitando holidayOverride ('feriado' força feriado; 'no_feriado' suprime o feriado oficial).
 * - A partir de 2027-01-01: manual — feriado só com holidayOverride==='feriado'; sem marcação usa
 *   finde/semana. O calendário não decide o tipo; `holidays` só rotula o nome quando marcado.
 */
export function dayTypeOf(
  date: IsoDate,
  holidays: HolidayLookup,
  weekendDays: readonly number[] = [0, 6],
  holidayOverride?: HolidayOverride | null,
): DayClassification {
  if (isManualHolidayDate(date)) {
    if (holidayOverride === 'feriado') {
      return { tipoDia: 'feriado', holidayName: holidays(date) };
    }
    return {
      tipoDia: weekendDays.includes(dayOfWeek(date)) ? 'finde' : 'semana',
      holidayName: null,
    };
  }

  // Regra anterior (<= 2026-12-31): detecção automática pelo calendário oficial.
  const officialHoliday = holidays(date);
  if (holidayOverride === 'feriado') return { tipoDia: 'feriado', holidayName: officialHoliday };
  if (holidayOverride !== 'no_feriado' && officialHoliday) {
    return { tipoDia: 'feriado', holidayName: officialHoliday };
  }
  return { tipoDia: weekendDays.includes(dayOfWeek(date)) ? 'finde' : 'semana', holidayName: null };
}

/** A rate field counts as filled only when it is a positive amount. */
export function isRateSet(value: Amount | null | undefined): value is Amount {
  return typeof value === 'number' && value > 0;
}

/**
 * R5 (prototype rule, decision D16): the exact rate; if empty, the weekday rate of the same
 * jornada; if that is empty too, the base (diurna/semana).
 */
export function rateFor(rates: Rates, jornada: Jornada, tipoDia: TipoDia): Amount {
  const row = rates[jornada];
  const exact = row[tipoDia];
  if (isRateSet(exact)) return exact;
  if (isRateSet(row.semana)) return row.semana;
  return rates.diurna.semana;
}

/** Where a rate came from, so the UI can say "hereda de …". */
export function rateSource(
  rates: Rates,
  jornada: Jornada,
  tipoDia: TipoDia,
): { jornada: Jornada; tipoDia: TipoDia } {
  if (isRateSet(rates[jornada][tipoDia])) return { jornada, tipoDia };
  if (isRateSet(rates[jornada].semana)) return { jornada, tipoDia: 'semana' };
  return { jornada: 'diurna', tipoDia: 'semana' };
}

export function normalizeBonificacion(value?: Amount | null): Amount {
  if (value === undefined || value === null) return 0;
  assertAmount(value);
  if (value < 0) {
    throw new Error(`Bonificacion must be a non-negative integer in minor units, got ${value}`);
  }
  return value;
}

export interface Preview extends DayClassification {
  jornada: Jornada;
  rate: Amount;
  minutes: number;
  hours: number;
  /** Base hours × rate before bonificación, whole minor units. */
  baseAmount: Amount;
  /** Normalized bonificación added to baseAmount (0 when disabled). */
  bonificacion: Amount;
  /** R6: rate × hours + bonificación, whole minor units. */
  suggestedAmount: Amount;
  /** Ends on the next day: show "+1 día". */
  nextDay: boolean;
}

export interface RatingContext {
  holidays: HolidayLookup;
  weekendDays?: readonly number[];
}

/** Captures the displayed terms of a shift so a pending submission can verify them at save time. */
export function shiftPricingKey(
  { date, start, end }: ShiftTimes,
  {
    tipoDia,
    holidayName,
    rate,
    suggestedAmount,
  }: Pick<Preview, 'tipoDia' | 'holidayName' | 'rate' | 'suggestedAmount'>,
): string {
  return JSON.stringify([date, start, end, tipoDia, holidayName, rate, suggestedAmount]);
}

/** Classifies a shift and computes its suggested amount. */
export function preview(rates: Rates, shift: ShiftTimes, ctx: RatingContext): Preview {
  const jornada = jornadaOf(shift.start);
  const day = dayTypeOf(shift.date, ctx.holidays, ctx.weekendDays, shift.holidayOverride);
  const rate = rateFor(rates, jornada, day.tipoDia);
  const minutes = durationMinutes(shift.start, shift.end);
  const hours = minutes / 60;
  const bonificacion = normalizeBonificacion(shift.bonificacion);
  const baseAmount = roundAmount((rate * minutes) / 60);
  return {
    jornada,
    ...day,
    rate,
    minutes,
    hours,
    baseAmount,
    bonificacion,
    suggestedAmount: baseAmount + bonificacion,
    nextDay: crossesMidnight(shift.start, shift.end),
  };
}

/** The institution's 12 h block for a jornada. */
export function blockFor(times: InstitutionTimes, jornada: Jornada): BlockTimes {
  return times[jornada];
}

/** A shift in one of the institution's blocks on a date. */
export function blockShift(date: IsoDate, times: InstitutionTimes, jornada: Jornada): ShiftTimes {
  const { start, end } = blockFor(times, jornada);
  return { date, start, end };
}

/**
 * Checks if any rate in the institution is >= 5x the base week rate (diurna.semana).
 * Returns the offending rate key, rate value, base rate, and the ratio, or null if all rates are within 5x.
 * Zero or absent baseline returns null (no warning, not false positive).
 */
export function checkRateThreshold(rates: Rates): {
  key: string;
  tipoDia: string;
  jornada: string;
  rate: Amount;
  baseRate: Amount;
  ratio: number;
} | null {
  const baseRate = rates.diurna.semana;
  if (!isRateSet(baseRate) || baseRate === 0) return null;

  // Collect all set rates
  const allRates: Array<{ key: string; jornada: string; tipoDia: string; value: Amount }> = [];
  for (const jornada of JORNADAS) {
    const row = rates[jornada];
    for (const tipoDia of TIPOS_DIA) {
      const value = row[tipoDia];
      if (isRateSet(value)) {
        allRates.push({ key: `${jornada}.${tipoDia}`, jornada, tipoDia, value });
      }
    }
  }

  // Check if any rate is >= 5x the base week rate
  for (const r of allRates) {
    if (r.value >= baseRate * 5) {
      return {
        key: r.key,
        jornada: r.jornada,
        tipoDia: r.tipoDia,
        rate: r.value,
        baseRate,
        ratio: Math.round(r.value / baseRate),
      };
    }
  }

  return null;
}

/**
 * Checks if the resolved rate for a specific shift is >= 5x the base week rate (diurna.semana).
 * Returns warning info if threshold exceeded.
 */
export function checkShiftRateThreshold(
  rates: Rates,
  shift: ShiftTimes,
  ctx: RatingContext,
): { rate: Amount; baseRate: Amount; ratio: number; tipoDia: string } | null {
  const jornada = jornadaOf(shift.start);
  const day = dayTypeOf(shift.date, ctx.holidays, ctx.weekendDays, shift.holidayOverride);
  const resolvedRate = rateFor(rates, jornada, day.tipoDia);
  const baseRate = rates.diurna.semana;

  if (!isRateSet(baseRate) || baseRate === 0) return null;
  if (resolvedRate >= baseRate * 5) {
    return {
      rate: resolvedRate,
      baseRate,
      ratio: Math.round(resolvedRate / baseRate),
      tipoDia: day.tipoDia,
    };
  }
  return null;
}

/**
 * Collects batch rate warnings for all shifts in a batch.
 * Returns summary of shifts that exceed 5x threshold, grouped by tipoDia.
 */
export function collectBatchRateWarnings(
  rates: Rates,
  shifts: ShiftTimes[],
  ctx: RatingContext,
): Array<{ tipoDia: string; count: number; rate: Amount; baseRate: Amount; ratio: number }> {
  const warnings = new Map<
    string,
    { count: number; rate: Amount; baseRate: Amount; ratio: number }
  >();

  for (const shift of shifts) {
    const warning = checkShiftRateThreshold(rates, shift, ctx);
    if (warning) {
      const key = warning.tipoDia;
      const existing = warnings.get(key);
      if (existing) {
        existing.count++;
      } else {
        warnings.set(key, {
          count: 1,
          rate: warning.rate,
          baseRate: warning.baseRate,
          ratio: warning.ratio,
        });
      }
    }
  }

  return [...warnings.entries()].map(([tipoDia, data]) => ({ tipoDia, ...data }));
}

/**
 * Checks if any guardia in a month for an institution has a FROZEN rate >= 5x the base week rate.
 * Uses g.rate and g.tipoDia from the guardia (historical snapshot), never recomputes with current rates.
 * Used for warning chips in summaries (calendar, resumen, finanzas).
 */
export function checkMonthRateWarning(
  rates: Rates,
  guardias: readonly Guardia[],
  institutionId: string,
  period: Period,
): {
  hasWarning: boolean;
  maxRatio: number;
  tipoDia: string;
  rate: Amount;
  baseRate: Amount;
} | null {
  const baseRate = rates.diurna.semana;
  if (!isRateSet(baseRate) || baseRate === 0) return null;

  let maxRatio = 0;
  let warningTipoDia = '';
  let warningRate = 0;

  for (const g of guardias) {
    if (g.institutionId !== institutionId) continue;
    if (periodOf(g.date) !== period) continue;
    if (g.deletedAt) continue;

    // Use FROZEN rate and tipoDia from the guardia (historical snapshot)
    // Do NOT recompute with current rates - this preserves historical accuracy
    const frozenRate = g.rate;
    const frozenTipoDia = g.tipoDia;

    if (frozenRate >= baseRate * 5) {
      const ratio = Math.round(frozenRate / baseRate);
      if (ratio > maxRatio) {
        maxRatio = ratio;
        warningTipoDia = frozenTipoDia;
        warningRate = frozenRate;
      }
    }
  }

  if (maxRatio > 0) {
    return { hasWarning: true, maxRatio, tipoDia: warningTipoDia, rate: warningRate, baseRate };
  }
  return null;
}

/**
 * R3: a 24 h shift is two consecutive 12 h guardias, each with its own rate.
 * Starting with the day block (7→7): diurna on `date`, nocturna on `date`.
 * Starting with the night block (19→19): nocturna on `date`, diurna on the next day.
 */
export function split24(
  date: IsoDate,
  times: InstitutionTimes,
  startWith: Jornada = 'diurna',
): [ShiftTimes, ShiftTimes] {
  if (startWith === 'diurna') {
    return [blockShift(date, times, 'diurna'), blockShift(date, times, 'nocturna')];
  }
  return [blockShift(date, times, 'nocturna'), blockShift(addDays(date, 1), times, 'diurna')];
}
