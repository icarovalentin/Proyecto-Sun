import { describe, expect, it } from 'vitest';
import { monthSwipeDirection } from '../src/calendar/useMonthSwipe';

describe('calendar month swipe intent', () => {
  it.each([
    [{ x: 200, y: 100 }, { x: 120, y: 105 }, 1],
    [{ x: 100, y: 100 }, { x: 180, y: 105 }, -1],
    [{ x: 100, y: 100 }, { x: 159, y: 100 }, 0],
    [{ x: 100, y: 100 }, { x: 175, y: 160 }, 0],
    [{ x: 100, y: 100 }, { x: 102, y: 220 }, 0],
    [{ x: 100, y: 100 }, { x: 100, y: 100 }, 0],
  ] as const)('classifies %o → %o as %s', (start, end, expected) => {
    expect(monthSwipeDirection(start, end)).toBe(expected);
  });
});
