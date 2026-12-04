import { useRef, type HTMLAttributes, type TouchEvent } from 'react';

type Point = { x: number; y: number };

/** Require a deliberate horizontal gesture and reject gestures dominated by vertical motion. */
export function monthSwipeDirection(start: Point, end: Point): -1 | 0 | 1 {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

export function useMonthSwipe(
  onChange: (direction: -1 | 1) => void,
): HTMLAttributes<HTMLDivElement> {
  const start = useRef<Point | null>(null);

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
    const touch = event.changedTouches[0]!;
    const direction = monthSwipeDirection(initial, { x: touch.clientX, y: touch.clientY });
    if (!direction) return;
    // Cancel only this touch's compatibility click; later pointer clicks remain independent.
    event.preventDefault();
    onChange(direction);
  }

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel: () => {
      start.current = null;
    },
    style: { touchAction: 'pan-y pinch-zoom' },
  };
}
