import { preview, split24, type RatingContext, type ShiftTimes } from './rates';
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
import { assertAmount } from './money';
import type { Amount, Jornada } from './types';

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
  | 'hours'
  | 'rate'
  | 'suggestedAmount'
  | 'amount'
  | 'amountIsManual'
>;

function snapshot(
  institution: Pick<Institution, 'rates'>,
  shift: ShiftTimes,
  ctx: RatingContext,
  manualAmount: Amount | undefined,
): Snapshot {
  const p = preview(institution.rates, shift, ctx);
  if (manualAmount !== undefined) assertAmount(manualAmount);
  const amountIsManual = manualAmount !== undefined && manualAmount !== p.suggestedAmount;
  return {
    jornada: p.jornada,
    tipoDia: p.tipoDia,
    holidayName: p.holidayName,
    hours: p.hours,
    rate: p.rate,
    suggestedAmount: p.suggestedAmount,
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
  const { date, start, end, note = '', amount } = input;
  return createRecord(
    {
      institutionId: institution.id,
      date,
      start,
      end,
      ...snapshot(institution, { date, start, end }, ctx, amount),
      note,
    },
    clock,
    ids,
  );
}

/** R3: registers a 24 h shift as two guardias of 12 h. */
export function create24h(
  institution: Pick<Institution, 'id' | 'rates' | 'times'>,
  date: string,
  ctx: RatingContext,
  startWith: Jornada = 'diurna',
  clock: Clock = systemClock,
  ids: IdSource = randomIds,
): [Guardia, Guardia] {
  const [a, b] = split24(date, institution.times, startWith);
  return [
    createGuardia(institution, a, ctx, clock, ids),
    createGuardia(institution, b, ctx, clock, ids),
  ];
}

/**
 * Changes date or times (e.g. dragging in the calendar) and recomputes the snapshot with the
 * institution's current rates. A manual amount is kept; otherwise the new suggestion applies.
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
  return touch(
    guardia,
    {
      date: shift.date,
      start: shift.start,
      end: shift.end,
      ...snapshot(institution, shift, ctx, manual),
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
