import type { HHMM, IsoDate, Period } from './types';

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export const MINUTES_PER_DAY = 1440;

export function isHHMM(value: string): boolean {
  return HHMM_RE.test(value);
}

/** Minutes since midnight. Throws on malformed input. */
export function toMinutes(time: HHMM): number {
  const m = HHMM_RE.exec(time);
  if (!m) throw new Error(`Invalid time "${time}", expected HH:MM`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function fromMinutes(minutes: number): HHMM {
  const m = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** R2: end minus start; when end <= start the shift crosses midnight and 24 h are added. */
export function durationMinutes(start: HHMM, end: HHMM): number {
  const d = toMinutes(end) - toMinutes(start);
  return d <= 0 ? d + MINUTES_PER_DAY : d;
}

export function hoursBetween(start: HHMM, end: HHMM): number {
  return durationMinutes(start, end) / 60;
}

/** True when the shift ends on the next calendar day ("+1 día"). */
export function crossesMidnight(start: HHMM, end: HHMM): boolean {
  return toMinutes(end) <= toMinutes(start);
}

export function isIsoDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function parts(date: IsoDate): [number, number, number] {
  if (!isIsoDate(date)) throw new Error(`Invalid date "${date}", expected YYYY-MM-DD`);
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

/** Days since 1970-01-01 for a civil date. Time-zone free. */
export function epochDay(date: IsoDate): number {
  const [y, m, d] = parts(date);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function fromEpochDay(day: number): IsoDate {
  const dt = new Date(day * 86_400_000);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function makeDate(year: number, month: number, day: number): IsoDate {
  return fromEpochDay(Math.round(Date.UTC(year, month - 1, day) / 86_400_000));
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromEpochDay(epochDay(date) + days);
}

/** Calendar days from `a` to `b` (positive when b is later). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return epochDay(b) - epochDay(a);
}

/** 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(date: IsoDate): number {
  return (((epochDay(date) + 4) % 7) + 7) % 7;
}

export function periodOf(date: IsoDate): Period {
  parts(date);
  return date.slice(0, 7);
}

export function isPeriod(value: string): boolean {
  return PERIOD_RE.test(value);
}

/** Absolute minute (since epoch, civil time) at which a shift starts. */
export function startMinute(date: IsoDate, start: HHMM): number {
  return epochDay(date) * MINUTES_PER_DAY + toMinutes(start);
}

/** The civil date "today" in a time zone, e.g. America/Asuncion. */
export function todayIn(timeZone: string, now: Date = new Date()): IsoDate {
  // Read the parts instead of a formatted string: the order and separators of a locale have
  // changed between browser versions.
  const values = new Map(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    })
      .formatToParts(now)
      .map((part) => [part.type, Number(part.value)]),
  );
  return makeDate(values.get('year')!, values.get('month')!, values.get('day')!);
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
