import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GESTURE_THRESHOLDS,
  detectDoubleTap,
  isEmptyCalendarCell,
  LONG_PRESS_EXTENDED_MS,
  matchesDoubleTapPoint,
  resolveGestureThresholds,
  shouldCancelLongPress,
} from '../src/calendar/calendarGestures';
import {
  DEMO_DOUBLE_TAP_DATE,
  DEMO_INSTITUTIONS,
  DEMO_MONTHS,
  DEMO_MOVE_FROM,
  DEMO_MOVE_TO,
  DEMO_PAINT_DATES,
  DEMO_SHIFTS,
} from '../src/demo/demoFixtures';
import {
  applyPracticeBackPop,
  applyPracticeDoubleTap,
  applyPracticeMonthStep,
  applyPracticeMove,
  applyPracticePaintPreset,
  applyPracticePaintToggle,
  applyPracticeSheetState,
  beginPracticePaint,
  clearPracticeDoubleTap,
  clearPracticePaint,
  countCompletedPractices,
  createInitialPracticeState,
  DEMO_STEPS,
  extendPracticePaint,
  reopenPracticeBackDetail,
  resolveDemoBackSwipe,
  resolveDemoMonthSwipe,
  resolveDemoSheetDrag,
  stepDemoMonth,
  undoPracticeMove,
} from '../src/demo/demoModel';
import { beginPaintStroke, extendPaintStroke } from '../src/guardias/datePaint';

describe('demo isolation & fixtures', () => {
  it('keeps demo modules strictly isolated from SunStore, auth, sync, and router history', () => {
    const demoFiles = [
      '../src/demo/demoFixtures.ts',
      '../src/demo/demoModel.ts',
      '../src/demo/GesturePracticeLab.tsx',
      '../src/demo/GestureDemoOverlay.tsx',
    ];
    for (const rel of demoFiles) {
      const source = readFileSync(resolve(import.meta.dirname, rel), 'utf8');
      const codeOnly = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(codeOnly).not.toMatch(
        /from\s+['"][^'"]*(?:data\/|SunContext|navigation\/backStack|OnboardingScreen)/,
      );
      expect(codeOnly).not.toMatch(/\buseSun\s*\(|window\.history/);
    }
  });

  it('freezes synthetic fixtures and labels institutions as fictional demo items', () => {
    expect(Object.isFrozen(DEMO_MONTHS)).toBe(true);
    expect(Object.isFrozen(DEMO_INSTITUTIONS)).toBe(true);
    expect(Object.isFrozen(DEMO_SHIFTS)).toBe(true);
    expect(DEMO_INSTITUTIONS.every((i) => i.name.includes('Demo'))).toBe(true);
    expect(DEMO_SHIFTS.some((s) => s.date === DEMO_DOUBLE_TAP_DATE)).toBe(false);
    expect(DEMO_STEPS).toHaveLength(6);
  });
});

describe('demoModel pure gesture logic', () => {
  it('clamps month swipe at bounds and rejects vertical or short drags', () => {
    expect(resolveDemoMonthSwipe({ x: 200, y: 100 }, { x: 110, y: 105 })).toBe(1);
    expect(resolveDemoMonthSwipe({ x: 100, y: 100 }, { x: 190, y: 105 })).toBe(-1);
    expect(resolveDemoMonthSwipe({ x: 100, y: 100 }, { x: 130, y: 100 })).toBe(0);
    expect(resolveDemoMonthSwipe({ x: 100, y: 100 }, { x: 170, y: 200 })).toBe(0);

    expect(stepDemoMonth(0, -1)).toEqual({ monthIndex: 0, changed: false });
    expect(stepDemoMonth(DEMO_MONTHS.length - 1, 1)).toEqual({
      monthIndex: DEMO_MONTHS.length - 1,
      changed: false,
    });

    let state = createInitialPracticeState();
    state = applyPracticeMonthStep(state, 1);
    expect(state.monthIndex).toBe(2);
    expect(state.completed.month).toBe(true);
  });

  it('supports move, undo, double-tap, sheet drag, back stack pop, and full reset', () => {
    let state = createInitialPracticeState();
    state = applyPracticeMonthStep(state, 1);
    expect(state.completed.month).toBe(true);
    state = applyPracticeMove(state, DEMO_MOVE_TO);
    expect(state.movedShiftDate).toBe(DEMO_MOVE_TO);
    expect(state.previousMovedShiftDate).toBe(DEMO_MOVE_FROM);
    expect(state.completed.move).toBe(true);

    state = undoPracticeMove(state);
    expect(state.movedShiftDate).toBe(DEMO_MOVE_FROM);
    expect(state.previousMovedShiftDate).toBeNull();

    state = applyPracticeDoubleTap(state);
    expect(state.doubleTapOpenedDate).toBe(DEMO_DOUBLE_TAP_DATE);
    expect(state.completed.doubleTap).toBe(true);
    state = clearPracticeDoubleTap(state);
    expect(state.doubleTapOpenedDate).toBeNull();

    expect(resolveDemoSheetDrag(-60, 'collapsed')).toBe('expanded');
    expect(resolveDemoSheetDrag(65, 'expanded')).toBe('closed');
    expect(resolveDemoSheetDrag(-10, 'collapsed')).toBe('collapsed');
    state = applyPracticeSheetState(state, 'expanded');
    expect(state.sheetState).toBe('expanded');
    expect(state.completed.sheet).toBe(true);

    expect(resolveDemoBackSwipe({ x: 20, y: 80 }, { x: 100, y: 85 })).toBe(true);
    expect(resolveDemoBackSwipe({ x: 100, y: 80 }, { x: 20, y: 80 })).toBe(false);
    expect(resolveDemoBackSwipe({ x: 20, y: 80 }, { x: 85, y: 180 })).toBe(false);
    state = applyPracticeBackPop(state);
    expect(state.backStack).toEqual(['calendar']);
    expect(applyPracticeBackPop(state).backStack).toEqual(['calendar']);
    Object.defineProperty(state.backStack, 'at', { value: undefined });
    expect(reopenPracticeBackDetail(state).backStack).toEqual(['calendar', 'detail']);

    state = applyPracticePaintPreset(state);
    expect(countCompletedPractices(state)).toBe(6);

    const reset = createInitialPracticeState();
    expect(countCompletedPractices(reset)).toBe(0);
    expect(reset.movedShiftDate).toBe(DEMO_MOVE_FROM);
    expect(reset.paintedDates).toEqual([]);
  });

  it('prevents double-toggle per cell during paint strokes and supports select/deselect', () => {
    const first = beginPaintStroke([], '2026-12-14');
    expect(first.selected).toEqual(['2026-12-14']);
    const second = extendPaintStroke(first.selected, first.stroke, '2026-12-15');
    expect(second.selected).toEqual(['2026-12-14', '2026-12-15']);
    // Re-entering an already-visited cell in the same stroke must be a no-op
    const revisit = extendPaintStroke(second.selected, second.stroke, '2026-12-14');
    expect(revisit.changed).toBe(false);
    expect(revisit.selected).toEqual(['2026-12-14', '2026-12-15']);

    // Deselect stroke
    const eraseStart = beginPaintStroke(['2026-12-14', '2026-12-15'], '2026-12-14');
    expect(eraseStart.stroke.mode).toBe('deselect');
    expect(eraseStart.selected).toEqual(['2026-12-15']);
    const eraseRevisit = extendPaintStroke(eraseStart.selected, eraseStart.stroke, '2026-12-14');
    expect(eraseRevisit.selected).toEqual(['2026-12-15']);

    // Practice wrappers track paintedDates & completion
    let pState = createInitialPracticeState();
    const p1 = beginPracticePaint(pState, DEMO_PAINT_DATES[0]!);
    const p2 = extendPracticePaint(p1.state, p1.stroke, DEMO_PAINT_DATES[1]!);
    const pRevisit = extendPracticePaint(p2.state, p2.stroke, DEMO_PAINT_DATES[0]!);
    expect(pRevisit.changed).toBe(false);
    expect(pRevisit.state.paintedDates).toEqual([DEMO_PAINT_DATES[0], DEMO_PAINT_DATES[1]]);
    expect(pRevisit.state.completed.paint).toBe(true);

    pState = applyPracticePaintToggle(clearPracticePaint(pRevisit.state), DEMO_PAINT_DATES[2]!);
    expect(pState.paintedDates).toEqual([DEMO_PAINT_DATES[2]]);
  });

  it('detects empty-day double-taps, backdrop matches, and long-press move cancellation', () => {
    expect(isEmptyCalendarCell({ diurnas: [], nocturnas: [] })).toBe(true);
    expect(
      isEmptyCalendarCell({
        diurnas: [{} as never],
        nocturnas: [],
      }),
    ).toBe(false);

    const first = detectDoubleTap(null, '2026-12-15', 1000, { x: 120, y: 240 });
    expect(first.triggered).toBe(false);
    expect(matchesDoubleTapPoint(first.next, 1200, 125, 244)).toBe('2026-12-15');
    expect(matchesDoubleTapPoint(first.next, 1200, 220, 244)).toBeNull();
    expect(matchesDoubleTapPoint(first.next, 1600, 125, 244)).toBeNull();

    const sameDaySecond = detectDoubleTap(first.next, '2026-12-15', 1200);
    expect(sameDaySecond.triggered).toBe(true);

    const otherDaySecond = detectDoubleTap(first.next, '2026-12-16', 1200);
    expect(otherDaySecond.triggered).toBe(false);

    const expired = detectDoubleTap(first.next, '2026-12-15', 1500);
    expect(expired.triggered).toBe(false);

    expect(shouldCancelLongPress({ x: 50, y: 50 }, { x: 55, y: 55 })).toBe(false);
    expect(shouldCancelLongPress({ x: 50, y: 50 }, { x: 70, y: 50 })).toBe(true);

    // Threshold defaults, overrides, and safety clamping
    expect(resolveGestureThresholds()).toEqual(DEFAULT_GESTURE_THRESHOLDS);
    expect(
      resolveGestureThresholds({ longPressMs: LONG_PRESS_EXTENDED_MS, doubleTapMaxDistancePx: 40 }),
    ).toEqual({
      ...DEFAULT_GESTURE_THRESHOLDS,
      longPressMs: 700,
      doubleTapMaxDistancePx: 40,
    });
    expect(resolveGestureThresholds({ longPressMs: 50, doubleTapMaxDistancePx: 999 })).toEqual({
      ...DEFAULT_GESTURE_THRESHOLDS,
      longPressMs: 250,
      doubleTapMaxDistancePx: 80,
    });
    expect(matchesDoubleTapPoint(first.next, 1200, 165, 240, 350, 50)).toBe('2026-12-15');
  });
});
