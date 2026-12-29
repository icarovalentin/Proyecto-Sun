import { durationMinutes, startMinute } from './time';
import type { HHMM, IsoDate } from './types';

export interface ShiftLike {
  id?: string;
  date: IsoDate;
  start: HHMM;
  end: HHMM;
  deletedAt?: string | null;
}

export type ConflictLevel = 'overlap' | 'sameDay' | 'free';

export interface ConflictReport<T extends ShiftLike> {
  /** Strongest finding: overlap (red, never saved) > sameDay (amber) > free (positive). */
  level: ConflictLevel;
  overlaps: T[];
  sameDay: T[];
}

/** [start, end) in absolute civil minutes. */
export function interval(s: ShiftLike): [number, number] {
  const a = startMinute(s.date, s.start);
  return [a, a + durationMinutes(s.start, s.end)];
}

export function overlaps(a: ShiftLike, b: ShiftLike): boolean {
  const [aS, aE] = interval(a);
  const [bS, bE] = interval(b);
  return aS < bE && bS < aE;
}

/**
 * R7: a real time overlap is refused when saving; the rest only informs. Overlap → overlap; another guardia starting the same
 * day without overlapping → sameDay. Ignores deleted records and the candidate itself.
 */
export function conflictsFor<T extends ShiftLike>(
  candidate: ShiftLike,
  others: readonly T[],
): ConflictReport<T> {
  const ov: T[] = [];
  const sd: T[] = [];
  for (const o of others) {
    if (o.deletedAt) continue;
    if (candidate.id !== undefined && o.id === candidate.id) continue;
    if (overlaps(candidate, o)) ov.push(o);
    else if (o.date === candidate.date) sd.push(o);
  }
  const level: ConflictLevel = ov.length ? 'overlap' : sd.length ? 'sameDay' : 'free';
  return { level, overlaps: ov, sameDay: sd };
}
