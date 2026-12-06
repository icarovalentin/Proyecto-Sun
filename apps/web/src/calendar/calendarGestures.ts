import type { IsoDate } from '@sun/core';
import type { CalendarCell } from './calendarModel';

export interface DoubleTapTracker {
  date: IsoDate;
  at: number;
  x?: number;
  y?: number;
}

export const DOUBLE_TAP_WINDOW_MS = 350;
export const LONG_PRESS_MS = 400;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 10;

export function isEmptyCalendarCell(cell: Pick<CalendarCell, 'diurnas' | 'nocturnas'>): boolean {
  return cell.diurnas.length === 0 && cell.nocturnas.length === 0;
}

export function detectDoubleTap(
  previous: DoubleTapTracker | null,
  date: IsoDate,
  now: number,
  coords?: { x: number; y: number },
  windowMs = DOUBLE_TAP_WINDOW_MS,
): { triggered: boolean; next: DoubleTapTracker | null } {
  if (
    previous &&
    previous.date === date &&
    now - previous.at >= 0 &&
    now - previous.at <= windowMs
  ) {
    return { triggered: true, next: null };
  }
  return {
    triggered: false,
    next: { date, at: now, x: coords?.x, y: coords?.y },
  };
}

/** Matches a quick second tap over the same screen area (e.g. when tap 1 opened a sheet). */
export function matchesDoubleTapPoint(
  previous: DoubleTapTracker | null,
  now: number,
  x: number,
  y: number,
  windowMs = DOUBLE_TAP_WINDOW_MS,
  maxDistancePx = 28,
): IsoDate | null {
  if (!previous || previous.x === undefined || previous.y === undefined) return null;
  if (now - previous.at < 0 || now - previous.at > windowMs) return null;
  const dist = Math.hypot(x - previous.x, y - previous.y);
  return dist <= maxDistancePx ? previous.date : null;
}

export function shouldCancelLongPress(
  start: { x: number; y: number },
  current: { x: number; y: number },
  tolerancePx = LONG_PRESS_MOVE_TOLERANCE_PX,
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) > tolerancePx;
}
