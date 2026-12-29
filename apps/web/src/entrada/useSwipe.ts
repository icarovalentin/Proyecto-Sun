import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
  beginScreenSwipe,
  endScreenSwipe,
  moveScreenSwipe,
  type SwipeSession,
} from '../navigation/screenSwipe';

/** Text being selected and sliders keep the finger for themselves. */
const OWN_GESTURE = 'input, textarea, [data-own-gesture]';

/**
 * Sideways drag with a finger or the mouse. The element needs `touch-action: pan-y`, so the page
 * still scrolls up and down. A drag never ends as a tap on the button where it began.
 */
export function useSwipe({
  onMove,
  onEnd,
}: {
  onMove: (dx: number) => void;
  /** 1 to go to the next page, -1 to the previous one, 0 when the drag was too short. */
  onEnd: (commit: -1 | 0 | 1) => void;
}) {
  const session = useRef<{ id: number; swipe: SwipeSession } | null>(null);
  const dragged = useRef(false);

  const finish = (event: ReactPointerEvent<HTMLElement>, canceled: boolean) => {
    const current = session.current;
    if (!current || current.id !== event.pointerId) return;
    session.current = null;
    if (current.swipe.intent !== 'horizontal') return;
    // The click of this same drag comes right after; a later one (Enter, a tap) is a real one.
    window.setTimeout(() => (dragged.current = false), 0);
    onEnd(
      canceled
        ? 0
        : endScreenSwipe(current.swipe, event.timeStamp, event.currentTarget.clientWidth),
    );
  };

  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      dragged.current = false;
      if (session.current || !event.isPrimary || event.button !== 0) return;
      if ((event.target as Element).closest(OWN_GESTURE)) return;
      const swipe = beginScreenSwipe(
        { x: event.clientX, y: event.clientY },
        event.timeStamp,
        window.innerWidth,
      );
      if (swipe) session.current = { id: event.pointerId, swipe };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const current = session.current;
      if (!current || current.id !== event.pointerId) return;
      const before = current.swipe.intent;
      current.swipe = moveScreenSwipe(current.swipe, { x: event.clientX, y: event.clientY });
      if (current.swipe.intent === 'vertical') {
        session.current = null;
        return;
      }
      if (current.swipe.intent !== 'horizontal') return;
      if (before === 'pending') {
        dragged.current = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
      onMove(event.clientX - current.swipe.start.x);
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => finish(event, false),
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => finish(event, true),
    onClickCapture: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (!dragged.current) return;
      dragged.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
