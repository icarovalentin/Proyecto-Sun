import type { CountryCode, Locale } from './countries';
import { isHHMM, isIsoDate, isPeriod } from './time';
import type {
  Amount,
  GuardiaTipo,
  HHMM,
  HolidayKind,
  HolidayOverride,
  InstitutionTimes,
  IsoDate,
  Jornada,
  Period,
  Rates,
  Timestamp,
  TipoDia,
} from './types';
import { GUARDIA_TIPOS, JORNADAS, TIPOS_DIA } from './types';

/** Every synced record carries these. `deletedAt` set = soft-deleted (so deletes sync too). */
export interface SyncMeta {
  /** UUID generated on the device. */
  id: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  deletedAt: Timestamp | null;
}

/** Usuario. `id` is the Supabase auth user id. */
export interface Profile extends SyncMeta {
  displayName: string | null;
  countryCode: CountryCode;
  locale: Locale;
}

/** Institución: a place the user works, with personal, private rates. */
export interface Institution extends SyncMeta {
  name: string;
  /** Hex color, used in calendar and charts. */
  color: string;
  rates: Rates;
  times: InstitutionTimes;
  /** Usual pay day of the following month, 1–28. */
  diaPago: number;
}

/**
 * Guardia: one 12 h block. Everything after `end` is the snapshot (R6, "la foto") taken
 * when it was registered; changing the institution's rates later never touches it.
 */
export interface Guardia extends SyncMeta {
  institutionId: string;
  date: IsoDate;
  start: HHMM;
  end: HHMM;
  jornada: Jornada;
  tipoDia: TipoDia;
  holidayName: string | null;
  /** Explicit holiday mark; 'feriado' applies holiday pricing. null/omitted: em 2027+ não marcado (semana/finde); em <=2026 usa o calendário automaticamente. */
  holidayOverride?: HolidayOverride | null;
  hours: number;
  rate: Amount;
  suggestedAmount: Amount;
  /** Optional integer bonus in minor units added on top of the rate suggestion (0 when disabled). */
  bonificacion?: Amount;
  /** The amount that counts. Feeds every total. */
  amount: Amount;
  /** True when the user typed `amount` instead of accepting the suggestion. */
  amountIsManual: boolean;
  note: string;
  /** Guardias esporádicas. Absent (or null) on old records means `regular`. */
  tipo?: GuardiaTipo | null;
  /** Who is covered, free text (e.g. "Dr. Javier"). Required when `tipo` is `cobertura`. */
  coberturaDe?: string | null;
  /**
   * Institution whose rates priced this shift, when the coverage happened at another one.
   * The guardia itself still belongs to `institutionId` (the batch it feeds).
   */
  institucionOriginalId?: string | null;
}

/** Cobro: created only when a monthly batch is marked as received (R8, R11). */
export interface Cobro extends SyncMeta {
  institutionId: string;
  period: Period;
  paidOn: IsoDate;
  /** null = received exactly the batch total. */
  amountReceived: Amount | null;
  note: string;
}

/**
 * Pago parcial (V2-3): one payment towards a batch that is not fully paid yet. The batch's
 * Cobro is still created only when it closes (paid in full, or closed short on purpose).
 */
export interface Pago extends SyncMeta {
  institutionId: string;
  period: Period;
  paidOn: IsoDate;
  amount: Amount;
  note: string;
}

/** Feriado: a row of the editable, per-country holiday table (read-only for users). */
export interface Holiday extends SyncMeta {
  countryCode: CountryCode;
  date: IsoDate;
  name: string;
  kind: HolidayKind;
  previousDate?: IsoDate | null;
}

export type EntityName = 'profiles' | 'institutions' | 'guardias' | 'cobros' | 'holidays';

export interface Clock {
  now(): Timestamp;
}
export interface IdSource {
  newId(): string;
}

export const systemClock: Clock = { now: () => new Date().toISOString() };

export const randomIds: IdSource = {
  newId() {
    const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (!c?.randomUUID) throw new Error('crypto.randomUUID is not available');
    return c.randomUUID();
  },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/** Adds fresh sync metadata to a new record. */
export function createRecord<T extends object>(
  fields: T,
  clock: Clock = systemClock,
  ids: IdSource = randomIds,
): T & SyncMeta {
  const now = clock.now();
  return { ...fields, id: ids.newId(), createdAt: now, updatedAt: now, deletedAt: null };
}

/**
 * The stamp for a change to a stored record: now, but always strictly after every stamp
 * given. Last write wins on `updatedAt`, so a device whose clock runs behind would
 * otherwise write a change older than the version it changes, and the server and the
 * other devices would ignore it.
 */
export function nextTimestamp(
  clock: Clock,
  ...after: ReadonlyArray<Timestamp | null | undefined>
): Timestamp {
  const now = clock.now();
  let latest = Date.parse(now);
  for (const t of after) {
    const n = t ? Date.parse(t) : NaN;
    if (!Number.isNaN(n) && n + 1 > latest) latest = n + 1;
  }
  return latest === Date.parse(now) ? now : new Date(latest).toISOString();
}

/** The latest of the stamps given (the first one when none parses). */
export function latestTimestamp(
  first: Timestamp,
  ...others: ReadonlyArray<Timestamp | null | undefined>
): Timestamp {
  let best = first;
  for (const t of others) {
    if (t && !Number.isNaN(Date.parse(t)) && Date.parse(t) > Date.parse(best)) best = t;
  }
  return best;
}

/** Applies a change and bumps `updatedAt` past the version it changes. */
export function touch<T extends SyncMeta>(
  record: T,
  changes: Partial<Omit<T, keyof SyncMeta>> = {},
  clock: Clock = systemClock,
): T {
  return { ...record, ...changes, updatedAt: nextTimestamp(clock, record.updatedAt) };
}

export function softDelete<T extends SyncMeta>(record: T, clock: Clock = systemClock): T {
  const at = nextTimestamp(clock, record.updatedAt);
  return { ...record, deletedAt: at, updatedAt: at };
}

export function restore<T extends SyncMeta>(record: T, clock: Clock = systemClock): T {
  return { ...record, deletedAt: null, updatedAt: nextTimestamp(clock, record.updatedAt) };
}

export function isAlive<T extends { deletedAt?: Timestamp | null }>(record: T): boolean {
  return !record.deletedAt;
}

export function alive<T extends { deletedAt?: Timestamp | null }>(records: readonly T[]): T[] {
  return records.filter(isAlive);
}

// ---------------------------------------------------------------- last write wins

function stamp(t: Timestamp): number {
  const n = Date.parse(t);
  if (Number.isNaN(n)) throw new Error(`Invalid timestamp "${t}"`);
  return n;
}

/** Deep equality on plain data, ignoring key order. */
export function sameRecord(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) =>
    sameRecord((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

export interface LwwResult<T> {
  value: T;
  winner: 'local' | 'remote';
  /** The losing version, when it actually differed (goes to the "recuperados" trash). */
  discarded: T | null;
}

/** Last write wins by `updatedAt`. On a tie the remote (server) copy wins, so every device agrees. */
export function resolveLww<T extends SyncMeta>(local: T, remote: T): LwwResult<T> {
  if (local.id !== remote.id) throw new Error('resolveLww: records have different ids');
  const localWins = stamp(local.updatedAt) > stamp(remote.updatedAt);
  const value = localWins ? local : remote;
  const loser = localWins ? remote : local;
  const differs = !sameRecord(loser, value);
  return { value, winner: localWins ? 'local' : 'remote', discarded: differs ? loser : null };
}

/** Merges two collections by id with LWW. Returns the merged list and the local versions that lost. */
export function mergeById<T extends SyncMeta>(
  local: readonly T[],
  remote: readonly T[],
): { merged: T[]; lostLocal: T[] } {
  const byId = new Map<string, T>(local.map((r) => [r.id, r]));
  const lostLocal: T[] = [];
  for (const r of remote) {
    const l = byId.get(r.id);
    if (!l) {
      byId.set(r.id, r);
      continue;
    }
    const res = resolveLww(l, r);
    byId.set(r.id, res.value);
    if (res.winner === 'remote' && res.discarded) lostLocal.push(l);
  }
  return { merged: [...byId.values()], lostLocal };
}

// ---------------------------------------------------------------- validation

/** Validation returns message keys (translated by the app), never text. */
export type ValidationError = string;

const HEX_RE = /^#[0-9a-f]{6}$/i;

function validRate(v: unknown, required: boolean): boolean {
  if (v === null || v === undefined) return !required;
  return typeof v === 'number' && Number.isSafeInteger(v) && (required ? v > 0 : v >= 0);
}

export function validateInstitution(
  i: Pick<Institution, 'name' | 'color' | 'rates' | 'times' | 'diaPago'>,
): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!i.name.trim()) errors.push('error.institution.nameRequired');
  if (!HEX_RE.test(i.color)) errors.push('error.institution.colorInvalid');
  if (!validRate(i.rates.diurna.semana, true)) errors.push('error.institution.baseRateRequired');
  for (const j of JORNADAS) {
    for (const t of TIPOS_DIA) {
      if (j === 'diurna' && t === 'semana') continue;
      if (!validRate(i.rates[j][t], false)) errors.push(`error.institution.rateInvalid.${j}.${t}`);
    }
  }
  for (const j of JORNADAS) {
    if (!isHHMM(i.times[j].start) || !isHHMM(i.times[j].end)) {
      errors.push(`error.institution.timesInvalid.${j}`);
    }
  }
  if (!Number.isInteger(i.diaPago) || i.diaPago < 1 || i.diaPago > 28) {
    errors.push('error.institution.diaPagoRange');
  }
  return errors;
}

export function validateGuardia(
  g: Pick<Guardia, 'institutionId' | 'date' | 'start' | 'end' | 'amount'> &
    Partial<Pick<Guardia, 'holidayOverride' | 'tipo' | 'coberturaDe' | 'institucionOriginalId'>> & {
      bonificacion?: Amount | null;
    },
): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!g.institutionId) errors.push('error.guardia.institutionRequired');
  if (!isIsoDate(g.date)) errors.push('error.guardia.dateInvalid');
  if (!isHHMM(g.start) || !isHHMM(g.end)) errors.push('error.guardia.timesInvalid');
  if (!Number.isSafeInteger(g.amount) || g.amount < 0) errors.push('error.guardia.amountInvalid');
  if (
    g.bonificacion !== undefined &&
    g.bonificacion !== null &&
    (!Number.isSafeInteger(g.bonificacion) || g.bonificacion < 0)
  ) {
    errors.push('error.guardia.bonificacionInvalid');
  }
  if (
    g.holidayOverride !== undefined &&
    g.holidayOverride !== null &&
    g.holidayOverride !== 'feriado' &&
    g.holidayOverride !== 'no_feriado'
  ) {
    errors.push('error.guardia.holidayOverrideInvalid');
  }
  if (
    g.tipo !== undefined &&
    g.tipo !== null &&
    !(GUARDIA_TIPOS as readonly string[]).includes(g.tipo)
  ) {
    errors.push('error.guardia.tipoInvalid');
  }
  const coberturaDeEmpty =
    g.coberturaDe !== undefined &&
    g.coberturaDe !== null &&
    (typeof g.coberturaDe !== 'string' || g.coberturaDe.trim().length === 0);
  if (coberturaDeEmpty) {
    errors.push('error.guardia.coberturaDeRequired');
  } else if (typeof g.coberturaDe === 'string' && g.coberturaDe.length > 120) {
    errors.push('error.guardia.coberturaDeTooLong');
  }
  if (g.tipo === 'cobertura' && !coberturaDeEmpty && g.coberturaDe == null) {
    errors.push('error.guardia.coberturaDeRequired');
  }
  if (
    g.institucionOriginalId !== undefined &&
    g.institucionOriginalId !== null &&
    (typeof g.institucionOriginalId !== 'string' || !g.institucionOriginalId)
  ) {
    errors.push('error.guardia.institucionOriginalInvalid');
  }
  return errors;
}

export function validatePago(
  p: Pick<Pago, 'institutionId' | 'period' | 'paidOn' | 'amount'>,
): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!p.institutionId) errors.push('error.cobro.institutionRequired');
  if (!isPeriod(p.period)) errors.push('error.cobro.periodInvalid');
  if (!isIsoDate(p.paidOn)) errors.push('error.cobro.paidOnInvalid');
  if (!Number.isSafeInteger(p.amount) || p.amount <= 0) errors.push('error.cobro.amountInvalid');
  return errors;
}

export function validateCobro(
  c: Pick<Cobro, 'institutionId' | 'period' | 'paidOn' | 'amountReceived'>,
): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!c.institutionId) errors.push('error.cobro.institutionRequired');
  if (!isPeriod(c.period)) errors.push('error.cobro.periodInvalid');
  if (!isIsoDate(c.paidOn)) errors.push('error.cobro.paidOnInvalid');
  if (
    c.amountReceived !== null &&
    (!Number.isSafeInteger(c.amountReceived) || c.amountReceived < 0)
  ) {
    errors.push('error.cobro.amountInvalid');
  }
  return errors;
}
