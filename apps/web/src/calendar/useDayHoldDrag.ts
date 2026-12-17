import { useEffect, useRef, type RefObject } from 'react';
import type { IsoDate } from '@sun/core';
import { HAPTIC, vibrate } from '../ui/haptics';

/** Which half of the split day cell the finger pressed: top = diurna, bottom = nocturna. */
export type DayHalf = 'top' | 'bottom';

export interface DayHoldDragOptions {
  /** The calendar grid; day buttons inside it carry `data-date`. */
  gridRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  longPressMs: number;
  /** Movement allowed before the hold starts; more than this is a swipe, not a hold. */
  tolerancePx: number;
  /** Changes whenever the grid element is replaced (e.g. the shown month), to rebind listeners. */
  rebindKey?: unknown;
  /** The guardia that a hold on this day and half would carry, or null when there is none. */
  pickGuardia: (date: IsoDate, half: DayHalf) => string | null;
  /** The carried guardia and the day under the finger; both null when the drag ends. */
  onHover: (guardiaId: string | null, date: IsoDate | null) => void;
  /** The finger let go over another day. */
  onDrop: (guardiaId: string, date: IsoDate) => void;
}

type Hold = {
  id: number;
  x: number;
  y: number;
  sourceDate: IsoDate;
  guardiaId: string;
  timer: ReturnType<typeof setTimeout> | null;
  active: boolean;
  over: IsoDate | null;
};

function dayAt(grid: HTMLElement, x: number, y: number): IsoDate | null {
  const element =
    typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
  const cell = element?.closest<HTMLElement>('[data-date]');
  if (!cell || !grid.contains(cell)) return null;
  return (cell.dataset.date as IsoDate | undefined) ?? null;
}

/**
 * Touch: hold a day for a moment, then drag the guardia to another day and let go.
 *
 * Moving before the hold completes leaves the touch alone, so a quick swipe still changes month.
 * Once the hold starts, the page stops scrolling and the month stays put until the finger lifts.
 * `claimed()` stays true from the hold until the next touch, so the month swipe can ignore it.
 * The phone vibrates briefly when the guardia is picked up and when it is let go on another day.
 */
export function useDayHoldDrag(options: DayHoldDragOptions): { claimed: () => boolean } {
  const latest = useRef(options);
  latest.current = options;
  const hold = useRef<Hold | null>(null);
  const claimed = useRef(false);

  const { gridRef, enabled, rebindKey } = options;
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !enabled) return;

    const clear = () => {
      const current = hold.current;
      hold.current = null;
      if (!current) return;
      if (current.timer) clearTimeout(current.timer);
      if (current.active) latest.current.onHover(null, null);
    };

    const onStart = (event: TouchEvent) => {
      clear();
      claimed.current = false;
      if (event.touches.length !== 1) return;
      const touch = event.touches[0]!;
      const cell =
        event.target instanceof Element ? event.target.closest<HTMLElement>('[data-date]') : null;
      const date = cell?.dataset.date as IsoDate | undefined;
      if (!cell || !date || !grid.contains(cell)) return;
      const box = cell.getBoundingClientRect();
      const half: DayHalf =
        box.height > 0 && touch.clientY > box.top + box.height / 2 ? 'bottom' : 'top';
      const guardiaId = latest.current.pickGuardia(date, half);
      if (!guardiaId) return;
      const next: Hold = {
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        sourceDate: date,
        guardiaId,
        timer: null,
        active: false,
        over: null,
      };
      next.timer = setTimeout(() => {
        if (hold.current !== next) return;
        next.timer = null;
        next.active = true;
        next.over = date;
        claimed.current = true;
        vibrate(HAPTIC.pickUp);
        latest.current.onHover(guardiaId, date);
      }, latest.current.longPressMs);
      hold.current = next;
    };

    const onMove = (event: TouchEvent) => {
      const current = hold.current;
      if (!current) return;
      const touch = Array.from(event.touches).find((item) => item.identifier === current.id);
      if (!touch || event.touches.length !== 1) {
        clear();
        return;
      }
      if (!current.active) {
        const moved = Math.hypot(touch.clientX - current.x, touch.clientY - current.y);
        if (moved > latest.current.tolerancePx) clear();
        return;
      }
      if (event.cancelable) event.preventDefault();
      const over = dayAt(grid, touch.clientX, touch.clientY);
      if (over !== current.over) {
        current.over = over;
        latest.current.onHover(current.guardiaId, over);
      }
    };

    const onEnd = (event: TouchEvent) => {
      const current = hold.current;
      if (!current) return;
      const touch = Array.from(event.changedTouches).find((item) => item.identifier === current.id);
      if (!touch) return;
      if (!current.active) {
        clear();
        return;
      }
      // The lift ends the drag; it must not also count as a tap that opens the day.
      if (event.cancelable) event.preventDefault();
      const target = dayAt(grid, touch.clientX, touch.clientY) ?? current.over;
      clear();
      if (target && target !== current.sourceDate) {
        vibrate(HAPTIC.drop);
        latest.current.onDrop(current.guardiaId, target);
      }
    };

    const onCancel = () => clear();
    // A long press would otherwise open the browser's context menu or text callout.
    const onContextMenu = (event: Event) => {
      if (hold.current) event.preventDefault();
    };

    grid.addEventListener('touchstart', onStart, { passive: true });
    grid.addEventListener('touchmove', onMove, { passive: false });
    grid.addEventListener('touchend', onEnd, { passive: false });
    grid.addEventListener('touchcancel', onCancel);
    grid.addEventListener('contextmenu', onContextMenu);
    return () => {
      grid.removeEventListener('touchstart', onStart);
      grid.removeEventListener('touchmove', onMove);
      grid.removeEventListener('touchend', onEnd);
      grid.removeEventListener('touchcancel', onCancel);
      grid.removeEventListener('contextmenu', onContextMenu);
      clear();
    };
  }, [gridRef, enabled, rebindKey]);

  return { claimed: () => claimed.current };
}
