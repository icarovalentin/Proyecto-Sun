import type { IsoDate } from '@sun/core';
import type { CalendarCell } from './calendarModel';

export interface DoubleTapTracker {
  date: IsoDate;
  at: number;
  x?: number;
  y?: number;
}

export const DOUBLE_TAP_WINDOW_MS = 350;
export const DOUBLE_TAP_MAX_DISTANCE_PX = 28;
export const LONG_PRESS_MS = 400;
export const LONG_PRESS_EXTENDED_MS = 700;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 10;

export interface GestureThresholds {
  doubleTapWindowMs: number;
  doubleTapMaxDistancePx: number;
  longPressMs: number;
  longPressMoveTolerancePx: number;
}

export const DEFAULT_GESTURE_THRESHOLDS: Readonly<GestureThresholds> = Object.freeze({
  doubleTapWindowMs: DOUBLE_TAP_WINDOW_MS,
  doubleTapMaxDistancePx: DOUBLE_TAP_MAX_DISTANCE_PX,
  longPressMs: LONG_PRESS_MS,
  longPressMoveTolerancePx: LONG_PRESS_MOVE_TOLERANCE_PX,
});

function clampThreshold(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function resolveGestureThresholds(
  overrides?: Partial<GestureThresholds>,
): GestureThresholds {
  return {
    doubleTapWindowMs: clampThreshold(
      overrides?.doubleTapWindowMs,
      DEFAULT_GESTURE_THRESHOLDS.doubleTapWindowMs,
      200,
      1000,
    ),
    doubleTapMaxDistancePx: clampThreshold(
      overrides?.doubleTapMaxDistancePx,
      DEFAULT_GESTURE_THRESHOLDS.doubleTapMaxDistancePx,
      12,
      80,
    ),
    longPressMs: clampThreshold(
      overrides?.longPressMs,
      DEFAULT_GESTURE_THRESHOLDS.longPressMs,
      250,
      1500,
    ),
    longPressMoveTolerancePx: clampThreshold(
      overrides?.longPressMoveTolerancePx,
      DEFAULT_GESTURE_THRESHOLDS.longPressMoveTolerancePx,
      4,
      32,
    ),
  };
}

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
  maxDistancePx = DOUBLE_TAP_MAX_DISTANCE_PX,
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
