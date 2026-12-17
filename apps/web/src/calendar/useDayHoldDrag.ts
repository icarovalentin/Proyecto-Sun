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
  /** Touch hold, or a held left mouse button. */
  kind: 'touch' | 'mouse';
  x: number;
  y: number;
  sourceDate: IsoDate;
  guardiaId: string;
  timer: ReturnType<typeof setTimeout> | null;
  active: boolean;
  over: IsoDate | null;
  /** Floating copy of the day that follows the finger or the mouse while dragging. */
  ghost: HTMLElement | null;
  /** Where inside the day the finger pressed, so the copy stays under the same spot. */
  grabX: number;
  grabY: number;
};

const GHOST_CLASS = 'sol-cal-drag-ghost';
const MOUSE_DRAG_CLASS = 'sol-cal-mouse-dragging';
const GHOST_TOP_MARGIN_PX = 8;
/** On a phone the copy floats this far above the finger, so the finger does not hide it. */
const TOUCH_LIFT_PX = 16;

/** A copy of the held day, fixed to the screen, that ignores the pointer and screen readers. */
function makeGhost(cell: HTMLElement): HTMLElement {
  const box = cell.getBoundingClientRect();
  const ghost = cell.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  ghost.removeAttribute('data-date');
  ghost.removeAttribute('role');
  ghost.removeAttribute('tabindex');
  for (const el of Array.from(ghost.querySelectorAll('[id],[data-date],[tabindex]'))) {
    el.removeAttribute('id');
    el.removeAttribute('data-date');
    el.removeAttribute('tabindex');
  }
  ghost.classList.remove('is-selected', 'is-drop-target', 'is-drag-source');
  ghost.classList.add(GHOST_CLASS);
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  ghost.style.width = `${box.width}px`;
  ghost.style.height = `${box.height}px`;
  // The mobile grid sizes its squares through this variable; the copy lives outside the grid.
  const cellHeight = getComputedStyle(cell).getPropertyValue('--cal-cell-h').trim();
  if (cellHeight) ghost.style.setProperty('--cal-cell-h', cellHeight);
  document.body.appendChild(ghost);
  return ghost;
}

function placeGhost(current: Hold, x: number, y: number) {
  if (!current.ghost) return;
  const top = Math.max(GHOST_TOP_MARGIN_PX, y - current.grabY);
  current.ghost.style.transform = `translate3d(${x - current.grabX}px, ${top}px, 0)`;
}

function dayAt(grid: HTMLElement, x: number, y: number): IsoDate | null {
  const element =
    typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
  const cell = element?.closest<HTMLElement>('[data-date]');
  if (!cell || !grid.contains(cell)) return null;
  return (cell.dataset.date as IsoDate | undefined) ?? null;
}

/**
 * Touch or mouse: hold a day for a moment, then drag the guardia to another day and let go.
 * While dragging, a copy of the day follows the finger (or the mouse) and the day underneath
 * is highlighted.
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
    let mouseCanceledByEscape = false;

    const clear = () => {
      const current = hold.current;
      hold.current = null;
      if (!current) return;
      if (current.timer) clearTimeout(current.timer);
      current.ghost?.remove();
      if (current.kind === 'mouse') {
        grid.classList.remove(MOUSE_DRAG_CLASS);
        stopMouse();
      }
      if (current.active) latest.current.onHover(null, null);
    };

    /** Shared by touch and mouse: the hold or button-down on a day with a guardia. */
    const begin = (
      kind: Hold['kind'],
      id: number,
      target: EventTarget | null,
      x: number,
      y: number,
    ): Hold | null => {
      const cell = target instanceof Element ? target.closest<HTMLElement>('[data-date]') : null;
      const date = cell?.dataset.date as IsoDate | undefined;
      if (!cell || !date || !grid.contains(cell)) return null;
      const box = cell.getBoundingClientRect();
      const half: DayHalf = box.height > 0 && y > box.top + box.height / 2 ? 'bottom' : 'top';
      const guardiaId = latest.current.pickGuardia(date, half);
      if (!guardiaId) return null;
      const next: Hold = {
        id,
        kind,
        x,
        y,
        sourceDate: date,
        guardiaId,
        timer: null,
        active: false,
        over: null,
        ghost: null,
        // A mouse pointer is thin, so the copy keeps the spot it pressed. A finger would cover
        // the copy, so on touch it sits centred just above the fingertip.
        grabX: kind === 'touch' ? box.width / 2 : x - box.left,
        grabY: kind === 'touch' ? box.height + TOUCH_LIFT_PX : y - box.top,
      };
      next.timer = setTimeout(() => {
        if (hold.current !== next) return;
        next.timer = null;
        next.active = true;
        claimed.current = true;
        vibrate(HAPTIC.pickUp);
        next.ghost = makeGhost(cell);
        placeGhost(next, next.x, next.y);
        if (kind === 'mouse') grid.classList.add(MOUSE_DRAG_CLASS);
        latest.current.onHover(guardiaId, null);
      }, latest.current.longPressMs);
      hold.current = next;
      return next;
    };

    /** Returns false when the move broke a hold that had not started yet. */
    const follow = (current: Hold, x: number, y: number): boolean => {
      if (!current.active) {
        const moved = Math.hypot(x - current.x, y - current.y);
        if (moved > latest.current.tolerancePx) {
          clear();
          return false;
        }
        return true;
      }
      placeGhost(current, x, y);
      const hoveredDay = dayAt(grid, x, y);
      const over = hoveredDay === current.sourceDate ? null : hoveredDay;
      if (over !== current.over) {
        current.over = over;
        latest.current.onHover(current.guardiaId, over);
      }
      return true;
    };

    /** Lets go; returns true when the drag had started, so the lift is not also a tap. */
    const finish = (current: Hold, x: number, y: number): boolean => {
      if (!current.active) {
        clear();
        return false;
      }
      const target = dayAt(grid, x, y) ?? current.over;
      clear();
      if (target && target !== current.sourceDate) {
        vibrate(HAPTIC.drop);
        latest.current.onDrop(current.guardiaId, target);
      }
      return true;
    };

    const onStart = (event: TouchEvent) => {
      mouseCanceledByEscape = false;
      clear();
      claimed.current = false;
      if (event.touches.length !== 1) return;
      const touch = event.touches[0]!;
      begin('touch', touch.identifier, event.target, touch.clientX, touch.clientY);
    };

    const onMove = (event: TouchEvent) => {
      const current = hold.current;
      if (!current || current.kind !== 'touch') return;
      const touch = Array.from(event.touches).find((item) => item.identifier === current.id);
      if (!touch || event.touches.length !== 1) {
        clear();
        return;
      }
      if (!follow(current, touch.clientX, touch.clientY) || !current.active) return;
      if (event.cancelable) event.preventDefault();
    };

    const onEnd = (event: TouchEvent) => {
      const current = hold.current;
      if (!current || current.kind !== 'touch') return;
      const touch = Array.from(event.changedTouches).find((item) => item.identifier === current.id);
      if (!touch) return;
      // The lift ends the drag; it must not also count as a tap that opens the day.
      if (finish(current, touch.clientX, touch.clientY) && event.cancelable) event.preventDefault();
    };

    // Mouse: hold the left button on a day, then drag. Touch pointers are left to the touch events.
    const onMouseMove = (event: PointerEvent) => {
      const current = hold.current;
      if (!current || current.kind !== 'mouse' || event.pointerId !== current.id) return;
      if (follow(current, event.clientX, event.clientY) && current.active) event.preventDefault();
    };
    const swallowClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const onMouseUp = (event: PointerEvent) => {
      const current = hold.current;
      if (!current || current.kind !== 'mouse' || event.pointerId !== current.id) return;
      if (finish(current, event.clientX, event.clientY)) {
        // The release ends the drag; the click that follows must not open a day.
        window.addEventListener('click', swallowClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallowClick, true), 0);
      }
    };
    const onMouseKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || hold.current?.kind !== 'mouse' || !hold.current.active) return;
      event.preventDefault();
      mouseCanceledByEscape = true;
      clear();
    };
    const onClickAfterEscape = (event: MouseEvent) => {
      if (!mouseCanceledByEscape || event.detail === 0) return;
      mouseCanceledByEscape = false;
      swallowClick(event);
    };
    const onMouseCancel = (event: PointerEvent) => {
      if (hold.current?.kind === 'mouse' && event.pointerId === hold.current.id) clear();
    };
    function stopMouse() {
      window.removeEventListener('pointermove', onMouseMove);
      window.removeEventListener('pointerup', onMouseUp);
      window.removeEventListener('pointercancel', onMouseCancel);
      window.removeEventListener('keydown', onMouseKeyDown);
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      mouseCanceledByEscape = false;
      clear();
      claimed.current = false;
      if (!begin('mouse', event.pointerId, event.target, event.clientX, event.clientY)) return;
      window.addEventListener('pointermove', onMouseMove);
      window.addEventListener('pointerup', onMouseUp);
      window.addEventListener('pointercancel', onMouseCancel);
      window.addEventListener('keydown', onMouseKeyDown);
    };
    // Without this the browser would start selecting text or its own drag of the button.
    const onDragStart = (event: Event) => {
      if (hold.current?.kind === 'mouse') event.preventDefault();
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
    grid.addEventListener('pointerdown', onPointerDown);
    grid.addEventListener('dragstart', onDragStart);
    grid.addEventListener('click', onClickAfterEscape, true);
    return () => {
      grid.removeEventListener('touchstart', onStart);
      grid.removeEventListener('touchmove', onMove);
      grid.removeEventListener('touchend', onEnd);
      grid.removeEventListener('touchcancel', onCancel);
      grid.removeEventListener('contextmenu', onContextMenu);
      grid.removeEventListener('pointerdown', onPointerDown);
      grid.removeEventListener('dragstart', onDragStart);
      grid.removeEventListener('click', onClickAfterEscape, true);
      clear();
      stopMouse();
    };
  }, [gridRef, enabled, rebindKey]);

  return { claimed: () => claimed.current };
}
