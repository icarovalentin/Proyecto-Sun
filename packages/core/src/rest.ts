import { interval } from './conflicts';
import { startMinute } from './time';
import type { HHMM, IsoDate, Timestamp } from './types';

/** One stored or candidate 12-hour block used by the rest-risk detector. */
export interface RestShift {
  id?: string;
  date: IsoDate;
  start: HHMM;
  end: HHMM;
  /** Stored snapshot hours. When omitted, the civil interval duration is used. */
  hours?: number;
  deletedAt?: Timestamp | null;
}

export type RestAlertSeverity = 'warning' | 'high';

/** A deterministic chain of blocks with less than the required rest between each pair. */
export interface RestAlertStreak {
  count: number;
  totalHours: number;
  minRestHours: number;
  startDate: IsoDate;
  endDate: IsoDate;
  dates: IsoDate[];
  severity: RestAlertSeverity;
  /** IDs of stored blocks. Candidate blocks without an ID are omitted. */
  guardiaIds: string[];
}

export interface RestAlertOptions {
  /** Minimum free time needed to break a chain. Defaults to 12 hours. */
  minRestMinutes?: number;
  /** Stored record IDs to ignore while simulating an edit. */
  excludeIds?: readonly string[];
}

export const MIN_REST_STREAK = 3;
export const DEFAULT_MIN_REST_MINUTES = 12 * 60;

interface TimedRestShift {
  shift: RestShift;
  startMinute: number;
  endMinute: number;
  hours: number;
}

function hoursFor(shift: RestShift, start: number, end: number): number {
  if (typeof shift.hours === 'number' && Number.isFinite(shift.hours) && shift.hours >= 0) {
    return shift.hours;
  }
  return (end - start) / 60;
}

function compareTimed(a: TimedRestShift, b: TimedRestShift): number {
  return (
    a.startMinute - b.startMinute ||
    a.endMinute - b.endMinute ||
    (a.shift.id ?? '').localeCompare(b.shift.id ?? '') ||
    a.shift.date.localeCompare(b.shift.date) ||
    a.shift.start.localeCompare(b.shift.start)
  );
}

function alertFor(chain: readonly TimedRestShift[]): RestAlertStreak | null {
  if (chain.length < MIN_REST_STREAK) return null;
  const rests = chain.slice(1).map((item, index) => {
    const previous = chain[index]!;
    return item.startMinute - previous.endMinute;
  });
  const dates = [...new Set(chain.map((item) => item.shift.date))];
  const ids = chain.flatMap((item) => (item.shift.id ? [item.shift.id] : []));
  return {
    count: chain.length,
    totalHours: chain.reduce((sum, item) => sum + item.hours, 0),
    minRestHours: Math.max(0, Math.min(...rests) / 60),
    startDate: chain[0]!.shift.date,
    endDate: chain[chain.length - 1]!.shift.date,
    dates,
    severity: chain.length === MIN_REST_STREAK ? 'warning' : 'high',
    guardiaIds: ids,
  };
}

/**
 * Finds chains of active guardias with less than 12 hours of civil rest by default.
 * Stored 24-hour shifts remain two consecutive blocks, so a 24h pair plus a following
 * 12h block correctly reaches the three-block warning threshold. No timestamps or local
 * timezone conversions are used.
 */
export function detectRestStreaks(
  shifts: readonly RestShift[],
  options: RestAlertOptions = {},
): RestAlertStreak[] {
  const minRestMinutes = options.minRestMinutes ?? DEFAULT_MIN_REST_MINUTES;
  if (!Number.isSafeInteger(minRestMinutes) || minRestMinutes < 0) {
    throw new Error('minRestMinutes must be a non-negative integer');
  }
  const excluded = new Set(options.excludeIds ?? []);
  const timed = shifts
    .filter((shift) => !shift.deletedAt && (shift.id === undefined || !excluded.has(shift.id)))
    .map((shift) => {
      const start = startMinute(shift.date, shift.start);
      const end = interval(shift)[1];
      return { shift, startMinute: start, endMinute: end, hours: hoursFor(shift, start, end) };
    })
    .sort(compareTimed);

  const alerts: RestAlertStreak[] = [];
  let chain: TimedRestShift[] = [];
  const flush = () => {
    const alert = alertFor(chain);
    if (alert) alerts.push(alert);
    chain = [];
  };

  for (const current of timed) {
    const previous = chain[chain.length - 1];
    if (!previous || current.startMinute - previous.endMinute < minRestMinutes) {
      chain.push(current);
    } else {
      flush();
      chain.push(current);
    }
  }
  flush();
  return alerts;
}
