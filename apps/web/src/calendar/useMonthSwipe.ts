import {
  useRef,
  type HTMLAttributes,
  type MouseEvent,
  type PointerEvent,
  type TouchEvent,
  type WheelEvent,
} from 'react';

type Point = { x: number; y: number };

/** Require a deliberate horizontal gesture and reject gestures dominated by vertical motion. */
export function monthSwipeDirection(start: Point, end: Point): -1 | 0 | 1 {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

/** Horizontal trackpad scroll (or Shift + wheel) needed before the month changes. */
export const WHEEL_MONTH_THRESHOLD = 80;
/** One month per gesture: ignore the tail of a trackpad swipe for this long. */
export const WHEEL_MONTH_COOLDOWN_MS = 600;
/** A pause this long between wheel events starts a new gesture. */
export const WHEEL_GESTURE_GAP_MS = 250;

export function useMonthSwipe(
  onChange: (direction: -1 | 1) => void,
  /** True while another gesture owns the touch (e.g. holding a day to move its guardia). */
  isClaimed?: () => boolean,
): HTMLAttributes<HTMLDivElement> {
  const start = useRef<Point | null>(null);
  const mouseStart = useRef<Point | null>(null);
  const suppressClick = useRef(false);
  const wheelDelta = useRef(0);
  const wheelLockedUntil = useRef(0);
  const lastWheelAt = useRef(0);

  function onTouchStart(event: TouchEvent<HTMLDivElement>) {
    const touch = event.touches.length === 1 ? event.touches[0] : null;
    start.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function onTouchMove(event: TouchEvent<HTMLDivElement>) {
    const touch = event.touches.length === 1 ? event.touches[0] : null;
    if (!start.current || !touch) {
      start.current = null;
      return;
    }
    const dx = Math.abs(touch.clientX - start.current.x);
    const dy = Math.abs(touch.clientY - start.current.y);
    if (dy > 12 && dy > dx) start.current = null;
  }

  function onTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const initial = start.current;
    start.current = null;
    if (!initial || event.touches.length || event.changedTouches.length !== 1) return;
    if (isClaimed?.()) return;
    const touch = event.changedTouches[0]!;
    const direction = monthSwipeDirection(initial, { x: touch.clientX, y: touch.clientY });
    if (!direction) return;
    // Cancel only this touch's compatibility click; later pointer clicks remain independent.
    event.preventDefault();
    onChange(direction);
  }

  // Desktop: drag with the mouse across the grid. Touch keeps its own handlers above.
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    mouseStart.current =
      event.pointerType === 'mouse' && event.button === 0
        ? { x: event.clientX, y: event.clientY }
        : null;
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const initial = mouseStart.current;
    mouseStart.current = null;
    if (!initial || event.pointerType !== 'mouse') return;
    // A held day being dragged with the mouse is moving a guardia, not changing month.
    if (isClaimed?.()) return;
    const direction = monthSwipeDirection(initial, { x: event.clientX, y: event.clientY });
    if (!direction) return;
    // The drag ended over a day; don't let the click that follows open it.
    suppressClick.current = true;
    onChange(direction);
  }

  function onClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  // Desktop: two-finger horizontal swipe on a trackpad.
  function onWheel(event: WheelEvent<HTMLDivElement>) {
    if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    const now = Date.now();
    if (now < wheelLockedUntil.current) {
      // Momentum from the same swipe keeps arriving; hold the lock until it stops.
      wheelLockedUntil.current = Math.max(wheelLockedUntil.current, now + WHEEL_GESTURE_GAP_MS);
      return;
    }
    if (now - lastWheelAt.current > WHEEL_GESTURE_GAP_MS) wheelDelta.current = 0;
    lastWheelAt.current = now;
    wheelDelta.current += event.deltaX;
    if (Math.abs(wheelDelta.current) < WHEEL_MONTH_THRESHOLD) return;
    const direction = wheelDelta.current > 0 ? 1 : -1;
    wheelDelta.current = 0;
    wheelLockedUntil.current = now + WHEEL_MONTH_COOLDOWN_MS;
    onChange(direction);
  }

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel: () => {
      start.current = null;
    },
    onPointerDown,
    onPointerUp,
    onPointerCancel: () => {
      mouseStart.current = null;
    },
    onClickCapture,
    onWheel,
    style: { touchAction: 'pan-y pinch-zoom', userSelect: 'none' },
  };
}
