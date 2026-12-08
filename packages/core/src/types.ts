import type { CountryCode } from './countries';

/** Civil date in the user's country, `YYYY-MM-DD`. Never a timestamp. */
export type IsoDate = string;
/** Wall-clock time, `HH:MM` (24 h). */
export type HHMM = string;
/** Billing period, `YYYY-MM`. */
export type Period = string;
/** ISO 8601 instant with offset, e.g. `2026-12-02T17:49:04.000Z`. Used only for sync metadata. */
export type Timestamp = string;
/**
 * Money as an integer in the currency's minor unit.
 * PYG has 0 decimals, so 1 unit = ₲ 1. BRL would store centavos.
 */
export type Amount = number;

/** R1: diurna starts 07:00–18:59, anything else is nocturna. */
export type Jornada = 'diurna' | 'nocturna';
/** R4: precedence feriado > finde > semana, always by the start day. */
export type TipoDia = 'semana' | 'finde' | 'feriado';
/** Manual holiday override per guardia: null/undefined uses automatic calendar/country rules. */
export type HolidayOverride = 'feriado' | 'no_feriado';

export const JORNADAS: readonly Jornada[] = ['diurna', 'nocturna'];
export const TIPOS_DIA: readonly TipoDia[] = ['semana', 'finde', 'feriado'];

/** One rate per hour, or null when the user left the field empty. */
export type RateRow = Record<TipoDia, Amount | null>;

/**
 * R5: up to 6 hourly rates per institution. Only `diurna.semana` (the base) is required.
 */
export interface Rates {
  diurna: { semana: Amount; finde: Amount | null; feriado: Amount | null };
  nocturna: RateRow;
}

export interface BlockTimes {
  start: HHMM;
  end: HHMM;
}

/** Default block times of an institution. A block is always the 12 h shift; 24 h = two blocks. */
export interface InstitutionTimes {
  diurna: BlockTimes;
  nocturna: BlockTimes;
}

export const DEFAULT_TIMES: InstitutionTimes = {
  diurna: { start: '07:00', end: '19:00' },
  nocturna: { start: '19:00', end: '07:00' },
};

/** Looks up the holiday name for a date, or null. */
export type HolidayLookup = (date: IsoDate) => string | null;

/** V5: tipoDia or 'bloqueado' for new guardia calculations when uncertainty exists. */
export type TipoDiaOuBloqueado = TipoDia | 'bloqueado';

/** V5: Holiday row with previousDate for transfer tracking (Supabase `holidays` table). */
export interface HolidayRow {
  countryCode: CountryCode;
  date: IsoDate;
  name: string;
  kind: HolidayKind;
  deletedAt?: string | null;
  previousDate?: IsoDate | null;
}

/** V5: Holiday entry for display/calculation. */
export interface HolidayEntry {
  date: IsoDate;
  name: string;
  kind: HolidayKind;
}

/** V5: Holiday kind. */
export type HolidayKind = 'fixed' | 'movable' | 'decree';

/** V5: Validated calendar with version/completude for atomic swap. */
export interface ValidatedCalendar {
  id: string;
  userId: string;
  version: string;
  year: number;
  country: CountryCode;
  entries: HolidayEntry[];
  isComplete: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  deletedAt: Timestamp | null;
}

/** V5: Result of holiday resolution with transfer metadata. */
export interface ResolveHolidaysResult {
  entries: HolidayEntry[];
  uncertainDates: Set<IsoDate>;
  hasIncompleteTransferSignal: boolean;
  usedValidatedCalendar: boolean;
  validatedCalendarVersion?: string;
  blockedDates: Set<IsoDate>;
}
