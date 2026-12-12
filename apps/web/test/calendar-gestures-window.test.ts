import { describe, expect, it } from 'vitest';
import {
  DOUBLE_TAP_MAX_DISTANCE_PX,
  DOUBLE_TAP_WINDOW_MS,
  detectDoubleTap,
  matchesDoubleTapPoint,
  resolveGestureThresholds,
  type DoubleTapTracker,
} from '../src/calendar/calendarGestures';

const DATE = '2026-12-28';
const T0 = 1_000_000;

function trackerAt(at: number): DoubleTapTracker {
  return { date: DATE, at, x: 140, y: 540 };
}

describe('double-tap window and distance thresholds', () => {
  it('keeps the shipped window at 350 ms and the reach at 28 px', () => {
    expect(DOUBLE_TAP_WINDOW_MS).toBe(350);
    expect(DOUBLE_TAP_MAX_DISTANCE_PX).toBe(28);
  });

  it('detects a second tap at the exact window edge and refuses one millisecond past it', () => {
    const previous = trackerAt(T0);
    expect(detectDoubleTap(previous, DATE, T0 + DOUBLE_TAP_WINDOW_MS).triggered).toBe(true);
    expect(detectDoubleTap(previous, DATE, T0 + DOUBLE_TAP_WINDOW_MS + 1).triggered).toBe(false);
  });

  it('restarts the tracker when the second tap is out of window', () => {
    const lateAt = T0 + DOUBLE_TAP_WINDOW_MS + 1;
    const late = detectDoubleTap(trackerAt(T0), DATE, lateAt, { x: 144, y: 542 });
    expect(late.triggered).toBe(false);
    expect(late.next).toEqual({ date: DATE, at: lateAt, x: 144, y: 542 });
  });

  it('refuses a second tap on another date even inside the window', () => {
    expect(detectDoubleTap(trackerAt(T0), '2026-12-29', T0 + 10).triggered).toBe(false);
  });

  it('matches a point on the surface opened by tap 1, at the edge and past it', () => {
    const previous = trackerAt(T0);
    expect(matchesDoubleTapPoint(previous, T0 + DOUBLE_TAP_WINDOW_MS, 144, 542)).toBe(DATE);
    expect(matchesDoubleTapPoint(previous, T0 + DOUBLE_TAP_WINDOW_MS + 1, 144, 542)).toBeNull();
  });

  it('bounds the reach at 28 px and refuses a tap further away', () => {
    const previous = trackerAt(T0);
    expect(matchesDoubleTapPoint(previous, T0 + 100, 140 + DOUBLE_TAP_MAX_DISTANCE_PX, 540)).toBe(
      DATE,
    );
    expect(
      matchesDoubleTapPoint(previous, T0 + 100, 140 + DOUBLE_TAP_MAX_DISTANCE_PX + 1, 540),
    ).toBeNull();
  });

  it('refuses a tracker without recorded coordinates and a clock that moved backwards', () => {
    const noCoords: DoubleTapTracker = { date: DATE, at: T0 };
    expect(matchesDoubleTapPoint(noCoords, T0 + 100, 140, 540)).toBeNull();
    expect(matchesDoubleTapPoint(trackerAt(T0), T0 - 1, 140, 540)).toBeNull();
  });

  it('clamps an overridden window into 200..1000 ms so no gesture becomes unreachable', () => {
    expect(resolveGestureThresholds({ doubleTapWindowMs: 0 }).doubleTapWindowMs).toBe(200);
    expect(resolveGestureThresholds({ doubleTapWindowMs: 5_000 }).doubleTapWindowMs).toBe(1_000);
    expect(resolveGestureThresholds({ doubleTapWindowMs: 400 }).doubleTapWindowMs).toBe(400);
    expect(resolveGestureThresholds({ doubleTapWindowMs: Number.NaN }).doubleTapWindowMs).toBe(350);
  });
});
