import {
  normalizeBonificacion,
  preview,
  split24,
  type RatingContext,
  type ShiftTimes,
  isRateSet,
} from './rates';
import {
  createRecord,
  randomIds,
  systemClock,
  touch,
  type Clock,
  type Guardia,
  type IdSource,
  type Institution,
} from './schema';
import { assertAmount, roundAmount } from './money';
import { durationMinutes } from './time';
import { calculateTipoDia, hasConfirmedHoliday, holidayLookupContract } from './holidays';
import type { CountryCode } from './countries';
import type { Amount, HolidayOverride, Jornada, ValidatedCalendar, HolidayRow } from './types';

export interface GuardiaInput extends ShiftTimes {
  note?: string;
  /** Final amount typed by the user. Omit to accept the suggestion. */
  amount?: Amount;
}

type Snapshot = Pick<
  Guardia,
  | 'jornada'
  | 'tipoDia'
  | 'holidayName'
  | 'holidayOverride'
  | 'hours'
  | 'rate'
  | 'suggestedAmount'
  | 'bonificacion'
  | 'amount'
  | 'amountIsManual'
>;

function snapshot(
  institution: Pick<Institution, 'rates'>,
  shift: ShiftTimes,
  ctx: RatingContext,
  manualAmount: Amount | undefined,
): Snapshot {
  const holidayOverride = shift.holidayOverride ?? null;
  const p = preview(institution.rates, shift, ctx);
  if (manualAmount !== undefined) {
    assertAmount(manualAmount);
    if (manualAmount < 0) throw new Error('Amount cannot be negative');
  }
  const amountIsManual = manualAmount !== undefined && manualAmount !== p.suggestedAmount;
  return {
    jornada: p.jornada,
    tipoDia: p.tipoDia,
    holidayName: p.holidayName,
    holidayOverride,
    hours: p.hours,
    rate: p.rate,
    suggestedAmount: p.suggestedAmount,
    bonificacion: p.bonificacion,
    amount: amountIsManual ? manualAmount : p.suggestedAmount,
    amountIsManual,
  };
}

/** Builds a new guardia with its amount snapshot (R6). */
export function createGuardia(
  institution: Pick<Institution, 'id' | 'rates'>,
  input: GuardiaInput,
  ctx: RatingContext,
  clock: Clock = systemClock,
  ids: IdSource = randomIds,
): Guardia {
  const { date, start, end, note = '', amount, bonificacion, holidayOverride } = input;
  return createRecord(
    {
      institutionId: institution.id,
      date,
      start,
      end,
      ...snapshot(institution, { date, start, end, bonificacion, holidayOverride }, ctx, amount),
      note,
    },
    clock,
    ids,
  );
}

export interface Create24hOptions {
  holidayOverride?: HolidayOverride | null;
  bonificacion?: Amount | null;
  note?: string;
  amount?: Amount;
}

/** R3: registers a 24 h shift as two guardias of 12 h. */
export function create24h(
  institution: Pick<Institution, 'id' | 'rates' | 'times'>,
  date: string,
  ctx: RatingContext,
  startWith: Jornada = 'diurna',
  clock: Clock = systemClock,
  ids: IdSource = randomIds,
  options?: Amount | Create24hOptions | null,
): [Guardia, Guardia] {
  const bonificacion =
    typeof options === 'object' && options !== null ? options.bonificacion : options;
  const note = typeof options === 'object' && options !== null ? options.note : undefined;
  const amount = typeof options === 'object' && options !== null ? options.amount : undefined;
  const [a, b] = split24(date, institution.times, startWith);
  const holidayOverride = typeof options === 'object' ? options?.holidayOverride : null;
  return [
    createGuardia(
      institution,
      {
        ...a,
        holidayOverride: a.date === date ? holidayOverride : null,
        bonificacion,
        note,
        amount,
      },
      ctx,
      clock,
      ids,
    ),
    createGuardia(
      institution,
      {
        ...b,
        holidayOverride: b.date === date ? holidayOverride : null,
        bonificacion,
        note,
        amount,
      },
      ctx,
      clock,
      ids,
    ),
  ];
}

/**
 * Changes date or times (e.g. dragging in the calendar) and recomputes the snapshot with the
 * institution's current rates. A manual amount is kept; otherwise the new suggestion applies.
 * A manual holiday override survives edits on the same date and resets to auto on date change
 * unless an explicit `holidayOverride` is passed.
 * Callers must check the batch lock first (see `canMoveGuardia`).
 */
export function rescheduleGuardia(
  guardia: Guardia,
  institution: Pick<Institution, 'rates'>,
  shift: ShiftTimes,
  ctx: RatingContext,
  clock: Clock = systemClock,
): Guardia {
  const manual = guardia.amountIsManual ? guardia.amount : undefined;
  const bonificacion =
    shift.bonificacion !== undefined ? shift.bonificacion : (guardia.bonificacion ?? 0);
  const holidayOverride =
    shift.holidayOverride !== undefined
      ? shift.holidayOverride
      : shift.date === guardia.date
        ? (guardia.holidayOverride ?? null)
        : null;
  return touch(
    guardia,
    {
      date: shift.date,
      start: shift.start,
      end: shift.end,
      ...snapshot(institution, { ...shift, bonificacion, holidayOverride }, ctx, manual),
    },
    clock,
  );
}

/** Returns a guardia's normalized optional bonus (0 when omitted or disabled). */
export function guardiaBonificacion(guardia: Pick<Guardia, 'bonificacion'>): Amount {
  return guardia.bonificacion ?? 0;
}

/** Sets or clears a guardia's bonificación without changing base rate or manual overrides. */
export function setGuardiaBonificacion(
  guardia: Guardia,
  bonificacion: Amount | null | undefined,
  clock: Clock = systemClock,
): Guardia {
  const nextBonus = normalizeBonificacion(bonificacion);
  const baseSuggested = Math.max(0, guardia.suggestedAmount - (guardia.bonificacion ?? 0));
  const nextSuggested = baseSuggested + nextBonus;
  const keepManual = guardia.amountIsManual && guardia.amount !== nextSuggested;
  return touch(
    guardia,
    {
      bonificacion: nextBonus,
      suggestedAmount: nextSuggested,
      amount: keepManual ? guardia.amount : nextSuggested,
      amountIsManual: keepManual,
    },
    clock,
  );
}

/** Sets the final amount (e.g. the institution pays a round number). */
export function setGuardiaAmount(
  guardia: Guardia,
  amount: Amount,
  clock: Clock = systemClock,
): Guardia {
  assertAmount(amount);
  if (amount < 0) throw new Error('Amount cannot be negative');
  return touch(guardia, { amount, amountIsManual: amount !== guardia.suggestedAmount }, clock);
}

/** Back to the suggested amount. */
export function resetGuardiaAmount(guardia: Guardia, clock: Clock = systemClock): Guardia {
  return touch(guardia, { amount: guardia.suggestedAmount, amountIsManual: false }, clock);
}

/**
 * V5: Snapshot using calculateTipoDia with full holiday table and validated calendar.
 * Throws if tipoDia is 'bloqueado' and no manual amount is provided, since a guardia
 * cannot be saved with an indeterminate tariff. The UI should prompt the user to
 * confirm the tipoDia manually before calling this function with a manual amount.
 *
 * If holidayOverride is provided, it takes precedence over calculateTipoDia for
 * rate calculation and display purposes (user manual confirmation).
 */
export function snapshotV5({
  institution,
  shift,
  holidayTable,
  validatedCalendar,
  manualAmount,
  country,
}: {
  institution: Pick<Institution, 'id' | 'rates'>;
  shift: ShiftTimes & { holidayOverride?: HolidayOverride | null };
  holidayTable: readonly HolidayRow[];
  validatedCalendar: ValidatedCalendar | null;
  manualAmount?: Amount;
  country: CountryCode;
}): Pick<
  Guardia,
  | 'jornada'
  | 'tipoDia'
  | 'holidayName'
  | 'holidayOverride'
  | 'hours'
  | 'rate'
  | 'suggestedAmount'
  | 'bonificacion'
  | 'amount'
  | 'amountIsManual'
> {
  const holidayOverride = shift.holidayOverride ?? null;
  const year = Number(shift.date.slice(0, 4));

  // Calculate tipoDia using V5 contract (respects holidayOverride)
  const tipoDiaCalc = calculateTipoDia(
    country,
    year,
    holidayTable,
    shift.date,
    validatedCalendar,
    holidayOverride,
  );

  if (tipoDiaCalc === 'bloqueado') {
    throw new Error('Tarifa bloqueada: data incerta sem calendário validado.');
  }

  const tipoDiaForStorage = tipoDiaCalc;

  // Get holiday name for display:
  // - If user explicitly set holidayOverride to 'feriado', show the holiday name (user confirmed it's a holiday)
  // - If user explicitly set holidayOverride to 'no_feriado', hide the holiday name (user confirmed it's NOT a holiday)
  // - Otherwise, show confirmed holidays from the contract
  let holidayName: string | null = null;
  if (holidayOverride === 'feriado') {
    holidayName = holidayLookupContract(country, holidayTable, validatedCalendar)(shift.date);
  } else if (
    holidayOverride !== 'no_feriado' &&
    hasConfirmedHoliday(country, year, holidayTable, shift.date, validatedCalendar)
  ) {
    holidayName = holidayLookupContract(country, holidayTable, validatedCalendar)(shift.date);
  }

  // Calculate rate based on effective tipoDia
  const jornada = shift.start >= '07:00' && shift.start < '19:00' ? 'diurna' : 'nocturna';
  const rate = isRateSet(institution.rates[jornada][tipoDiaForStorage])
    ? institution.rates[jornada][tipoDiaForStorage]
    : isRateSet(institution.rates[jornada].semana)
      ? institution.rates[jornada].semana
      : institution.rates.diurna.semana;

  const minutes = durationMinutes(shift.start, shift.end);
  const hours = minutes / 60;
  const bonificacion = normalizeBonificacion(shift.bonificacion);
  const baseAmount = roundAmount((rate * minutes) / 60);
  const suggestedAmount = baseAmount + bonificacion;

  if (manualAmount !== undefined) {
    assertAmount(manualAmount);
    if (manualAmount < 0) throw new Error('Amount cannot be negative');
  }
  const amountIsManual = manualAmount !== undefined && manualAmount !== suggestedAmount;

  return {
    jornada,
    tipoDia: tipoDiaForStorage,
    holidayName,
    holidayOverride,
    hours,
    rate,
    suggestedAmount,
    bonificacion,
    amount: amountIsManual ? manualAmount : suggestedAmount,
    amountIsManual,
  };
}

/**
 * V5: Reschedule a guardia using V5 contract (calculateTipoDia).
 */
export function rescheduleGuardiaV5(
  guardia: Guardia,
  institution: Pick<Institution, 'id' | 'rates'>,
  shift: ShiftTimes,
  holidayTable: readonly HolidayRow[],
  validatedCalendar: ValidatedCalendar | null,
  country: CountryCode,
  clock: Clock = systemClock,
): Guardia {
  const manual = guardia.amountIsManual ? guardia.amount : undefined;
  const bonificacion =
    shift.bonificacion !== undefined ? shift.bonificacion : (guardia.bonificacion ?? 0);
  const holidayOverride =
    shift.holidayOverride !== undefined
      ? shift.holidayOverride
      : shift.date === guardia.date
        ? (guardia.holidayOverride ?? null)
        : null;
  return touch(
    guardia,
    {
      date: shift.date,
      start: shift.start,
      end: shift.end,
      ...snapshotV5({
        institution,
        shift: { ...shift, bonificacion, holidayOverride },
        holidayTable,
        validatedCalendar,
        manualAmount: manual,
        country,
      }),
    },
    clock,
  );
}
