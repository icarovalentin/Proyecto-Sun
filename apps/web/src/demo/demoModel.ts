import type { IsoDate } from '@sun/core';
import { monthSwipeDirection } from '../calendar/useMonthSwipe';
import { beginPaintStroke, extendPaintStroke, type PaintStroke } from '../guardias/datePaint';
import { toggleDateSelection } from '../guardias/registroModel';
import {
  DEMO_DOUBLE_TAP_DATE,
  DEMO_MONTHS,
  DEMO_MOVE_FROM,
  DEMO_PAINT_DATES,
} from './demoFixtures';

export const DEMO_STEPS = [
  'welcome',
  'calendar',
  'register',
  'summary',
  'practice',
  'ready',
] as const;

export type DemoStepId = (typeof DEMO_STEPS)[number];

export const PRACTICE_IDS = ['month', 'move', 'doubleTap', 'paint', 'sheet', 'back'] as const;
export type PracticeId = (typeof PRACTICE_IDS)[number];

export interface Point {
  x: number;
  y: number;
}

export type DemoSheetState = 'collapsed' | 'expanded' | 'closed';
export type DemoBackScreen = 'calendar' | 'detail';

export interface DemoPracticeState {
  readonly completed: Readonly<Record<PracticeId, boolean>>;
  readonly monthIndex: number;
  readonly movedShiftDate: IsoDate;
  readonly previousMovedShiftDate: IsoDate | null;
  readonly doubleTapOpenedDate: IsoDate | null;
  readonly paintedDates: readonly IsoDate[];
  readonly sheetState: DemoSheetState;
  readonly backStack: readonly DemoBackScreen[];
}

export function createInitialPracticeState(): DemoPracticeState {
  return {
    completed: {
      month: false,
      move: false,
      doubleTap: false,
      paint: false,
      sheet: false,
      back: false,
    },
    monthIndex: 1,
    movedShiftDate: DEMO_MOVE_FROM,
    previousMovedShiftDate: null,
    doubleTapOpenedDate: null,
    paintedDates: [],
    sheetState: 'collapsed',
    backStack: ['calendar', 'detail'],
  };
}

export function countCompletedPractices(state: DemoPracticeState): number {
  return PRACTICE_IDS.filter((id) => state.completed[id]).length;
}

export function stepDemoMonth(
  monthIndex: number,
  direction: -1 | 1,
): { monthIndex: number; changed: boolean } {
  const clamped = Math.max(0, Math.min(DEMO_MONTHS.length - 1, monthIndex + direction));
  return { monthIndex: clamped, changed: clamped !== monthIndex };
}

export function resolveDemoMonthSwipe(start: Point, end: Point): -1 | 0 | 1 {
  return monthSwipeDirection(start, end);
}

export function applyPracticeMonthStep(
  state: DemoPracticeState,
  direction: -1 | 1,
): DemoPracticeState {
  const { monthIndex, changed } = stepDemoMonth(state.monthIndex, direction);
  if (!changed) return state;
  return {
    ...state,
    monthIndex,
    completed: { ...state.completed, month: true },
  };
}

export function applyPracticeMove(
  state: DemoPracticeState,
  targetDate: IsoDate,
): DemoPracticeState {
  if (targetDate === state.movedShiftDate) return state;
  return {
    ...state,
    previousMovedShiftDate: state.movedShiftDate,
    movedShiftDate: targetDate,
    completed: { ...state.completed, move: true },
  };
}

export function undoPracticeMove(state: DemoPracticeState): DemoPracticeState {
  if (!state.previousMovedShiftDate) return state;
  return {
    ...state,
    movedShiftDate: state.previousMovedShiftDate,
    previousMovedShiftDate: null,
  };
}

export function applyPracticeDoubleTap(
  state: DemoPracticeState,
  date: IsoDate = DEMO_DOUBLE_TAP_DATE,
): DemoPracticeState {
  return {
    ...state,
    doubleTapOpenedDate: date,
    completed: { ...state.completed, doubleTap: true },
  };
}

export function clearPracticeDoubleTap(state: DemoPracticeState): DemoPracticeState {
  return { ...state, doubleTapOpenedDate: null };
}

export function applyPracticePaintToggle(
  state: DemoPracticeState,
  date: IsoDate,
): DemoPracticeState {
  const nextDates = toggleDateSelection(state.paintedDates, date);
  return {
    ...state,
    paintedDates: nextDates,
    completed: {
      ...state.completed,
      paint: state.completed.paint || nextDates.length >= 2,
    },
  };
}

export function beginPracticePaint(
  state: DemoPracticeState,
  date: IsoDate,
): { state: DemoPracticeState; stroke: PaintStroke } {
  const { selected, stroke } = beginPaintStroke(state.paintedDates, date);
  return {
    stroke,
    state: {
      ...state,
      paintedDates: selected,
      completed: {
        ...state.completed,
        paint: state.completed.paint || selected.length >= 2,
      },
    },
  };
}

export function extendPracticePaint(
  state: DemoPracticeState,
  stroke: PaintStroke,
  date: IsoDate,
): { state: DemoPracticeState; stroke: PaintStroke; changed: boolean } {
  const result = extendPaintStroke(state.paintedDates, stroke, date);
  return {
    stroke: result.stroke,
    changed: result.changed,
    state: {
      ...state,
      paintedDates: result.selected,
      completed: {
        ...state.completed,
        paint: state.completed.paint || result.selected.length >= 2,
      },
    },
  };
}

export function applyPracticePaintPreset(state: DemoPracticeState): DemoPracticeState {
  const preset = DEMO_PAINT_DATES.slice(0, 3);
  return {
    ...state,
    paintedDates: [...preset],
    completed: { ...state.completed, paint: true },
  };
}

export function clearPracticePaint(state: DemoPracticeState): DemoPracticeState {
  return { ...state, paintedDates: [] };
}

export function resolveDemoSheetDrag(dy: number, current: DemoSheetState): DemoSheetState {
  if (current === 'closed') return 'closed';
  if (dy <= -45) return 'expanded';
  if (dy >= 50) return 'closed';
  return current;
}

export function applyPracticeSheetState(
  state: DemoPracticeState,
  sheetState: DemoSheetState,
): DemoPracticeState {
  return {
    ...state,
    sheetState,
    completed: { ...state.completed, sheet: true },
  };
}

export function resolveDemoBackSwipe(start: Point, end: Point): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return dx >= 60 && dx >= Math.abs(dy) * 1.5;
}

export function applyPracticeBackPop(state: DemoPracticeState): DemoPracticeState {
  if (state.backStack.length <= 1) return state;
  return {
    ...state,
    backStack: state.backStack.slice(0, -1),
    completed: { ...state.completed, back: true },
  };
}

export function reopenPracticeBackDetail(state: DemoPracticeState): DemoPracticeState {
  if (state.backStack[state.backStack.length - 1] === 'detail') return state;
  return {
    ...state,
    backStack: [...state.backStack, 'detail'],
  };
}
