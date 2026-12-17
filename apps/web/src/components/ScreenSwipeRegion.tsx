import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Translator } from '@sun/i18n';
import type { AppRoute } from '../routes';
import { isPageFormDirty } from '../pwa/swUpdate';
import { ScreenSwipePreview, type PreviewData } from './ScreenSwipePreview';
import {
  beginScreenSwipe,
  endScreenSwipe,
  moveScreenSwipe,
  screenNeighbor,
  translateXFromMatrix,
  type SwipeSession,
  type SwipeTab,
} from '../navigation/screenSwipe';

/**
 * Where the bar's active-tab mark sits while the screen follows the finger.
 *
 * The screen moves with the finger, so the next screen arrives from the opposite side; the mark
 * walks the other way, toward the tab that is arriving, and lands on it after a full screen.
 */
export function indicatorShift(panelOffset: number, panelWidth: number, barWidth: number): number {
  if (panelWidth <= 0 || barWidth <= 0) return 0;
  const shift = (-panelOffset / panelWidth) * (barWidth / 5);
  return shift === 0 ? 0 : shift;
}

type Props = {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  t: Translator;
  previewData?: PreviewData;
  barRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  disabled?: boolean;
};

/** Gesture surface is separate from the content, so controls and nested gestures keep priority. */
export function ScreenSwipeRegion({
  route,
  onNavigate,
  t,
  children,
  previewData,
  barRef,
  disabled,
}: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const session = useRef<SwipeSession | null>(null);
  const suppressTouchSequence = useRef(false);
  const originOffset = useRef(0);
  const headers = useRef<Array<{ node: HTMLElement; transform: string; transition: string }>>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoreFocus = useRef(false);
  const pendingAnnouncement = useRef<SwipeTab | null>(null);
  /** The element focus is allowed to keep during this gesture. Starts at focusAtStart. */
  const focusAnchor = useRef<Element | null>(null);
  /** Latched: once focus leaves, the gesture stays cancelled through the session and animation. */
  const focusCancelled = useRef(false);
  /** Latest settleBack, so the focus listener never needs to depend on a per-render function. */
  const settleRef = useRef<() => void>(() => {});
  const [neighbor, setNeighbor] = useState<SwipeTab | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const isEnabled =
    !disabled &&
    (route === 'resumen' ||
      route === 'finanzas' ||
      route === 'calendario' ||
      route === 'equipos' ||
      route === 'perfil');
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const navigationBlocked = () =>
    Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).some(
      (dialog) => !dialog.closest('[hidden]'),
    ) || isPageFormDirty(document, true);
  const label = useCallback(
    (tab: SwipeTab) => t.t(tab === 'finanzas' ? 'nav.finanzasShort' : `nav.${tab}`),
    [t],
  );

  /**
   * Decides whether a focus change cancels the gesture.
   *
   * Landing on the bar from outside it is the normal result of touching a link, so it is allowed
   * once and becomes the new anchor. Anything else cancels: leaving the bar, or swapping between
   * bar items when the gesture started on one of them.
   */
  const focusChangeCancels = useCallback(
    (active: Element | null, anchor: Element | null) => {
      if (!active) return true;
      if (active === anchor) return false;
      const bar = barRef.current;
      const activeInBar = !!bar?.contains(active);
      const anchorInBar = !!anchor && !!bar?.contains(anchor);
      return !(activeInBar && !anchorInBar);
    },
    [barRef],
  );

  /** Ends the in-flight gesture or animation without navigating, keeping the focus cancel latched. */
  const cancelForFocus = useCallback(() => {
    focusCancelled.current = true;
    if (session.current?.intent === 'horizontal') suppressTouchSequence.current = true;
    session.current = null;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    settleRef.current();
  }, []);

  const clearVisual = useCallback(() => {
    originOffset.current = 0;
    for (const { node, transform, transition } of headers.current) {
      node.style.transform = transform;
      node.style.transition = transition;
    }
    headers.current = [];
    if (panel.current) {
      panel.current.style.transition = '';
      panel.current.style.transform = '';
    }
    if (ghost.current) {
      ghost.current.style.transition = '';
      ghost.current.style.transform = '';
    }
    const indicator = barRef.current?.querySelector<HTMLElement>('.sol-nav-swipe-indicator');
    if (indicator) {
      indicator.style.transition = '';
      indicator.style.transform = '';
    }
    setNeighbor(null);
  }, [barRef]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    session.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    focusAnchor.current = null;
    focusCancelled.current = false;
    clearVisual();
    const announced = pendingAnnouncement.current;
    pendingAnnouncement.current = null;
    setAnnouncement(announced === route ? label(announced) : '');
    if (restoreFocus.current) {
      restoreFocus.current = false;
      const heading = panel.current?.querySelector<HTMLElement>('h1');
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      } else if (
        route === 'resumen' ||
        route === 'finanzas' ||
        route === 'calendario' ||
        route === 'equipos' ||
        route === 'perfil'
      ) {
        setAnnouncement(label(route));
      }
    }
  }, [route, label, clearVisual]);

  // A focus move during the session or its settle animation cancels the gesture for good.
  useEffect(() => {
    if (!isEnabled) return;
    const onFocusIn = () => {
      if (focusCancelled.current) return;
      if (!session.current && !timer.current) return;
      if (focusChangeCancels(document.activeElement, focusAnchor.current)) {
        cancelForFocus();
        return;
      }
      focusAnchor.current = document.activeElement;
    };
    // A drop to no destination emits focusout alone, with no focusin to pair it, wherever the
    // focused element sits; the allowed out->bar move always carries a relatedTarget.
    const onFocusOut = (event: FocusEvent) => {
      if (focusCancelled.current) return;
      if (!session.current && !timer.current) return;
      if (event.relatedTarget !== null) return;
      cancelForFocus();
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, [isEnabled, focusChangeCancels, cancelForFocus]);

  function start(event: TouchEvent) {
    if (event.touches.length !== 1) {
      if (session.current?.intent === 'horizontal') suppressTouchSequence.current = true;
      session.current = null;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      focusAnchor.current = null;
      focusCancelled.current = false;
      clearVisual();
      return;
    }
    if (!isEnabled || navigationBlocked()) return;
    suppressTouchSequence.current = false;
    const touch = event.touches[0]!;
    const bounds = barRef.current?.getBoundingClientRect();
    if (
      !bounds ||
      touch.clientX < bounds.left ||
      touch.clientX > bounds.right ||
      touch.clientY < bounds.top ||
      touch.clientY > bounds.bottom
    )
      return;
    const initial = beginScreenSwipe(
      { x: touch.clientX, y: touch.clientY },
      event.timeStamp,
      window.innerWidth,
    );
    if (!initial) return;
    focusAnchor.current = document.activeElement;
    focusCancelled.current = false;
    if (timer.current && panel.current) {
      const offset = translateXFromMatrix(getComputedStyle(panel.current).transform);
      clearTimeout(timer.current);
      timer.current = null;
      panel.current.style.transition = 'none';
      panel.current.style.transform = `translateX(${offset}px)`;
      for (const { node } of headers.current) {
        node.style.transition = 'none';
        node.style.transform = `translateX(${-offset}px)`;
      }
      if (ghost.current) {
        ghost.current.style.transition = 'none';
        ghost.current.style.transform = `translateX(${offset + (offset < 0 ? panel.current.clientWidth : -panel.current.clientWidth)}px)`;
      }
      const indicator = barRef.current?.querySelector<HTMLElement>('.sol-nav-swipe-indicator');
      if (indicator) {
        indicator.style.transition = 'none';
        indicator.style.transform = `translateX(${indicatorShift(offset, panel.current.clientWidth, barRef.current?.clientWidth ?? 0)}px)`;
      }
      originOffset.current = offset;
    } else {
      const nodes =
        panel.current?.querySelectorAll<HTMLElement>('header, .sol-cal-title-wrap, h1') ?? [];
      headers.current = Array.from(nodes)
        .filter((node) => node.tagName !== 'H1' || !node.closest('header, .sol-cal-title-wrap'))
        .map((node) => ({
          node,
          transform: node.style.transform,
          transition: node.style.transition,
        }));
    }
    session.current = initial;
  }
  function move(event: TouchEvent) {
    if (!session.current || event.touches.length !== 1) {
      if (session.current?.intent === 'horizontal') suppressTouchSequence.current = true;
      session.current = null;
      focusAnchor.current = null;
      clearVisual();
      return;
    }
    const touch = event.touches[0]!;
    const next = moveScreenSwipe(session.current, { x: touch.clientX, y: touch.clientY });
    if (navigationBlocked() || focusCancelled.current) {
      if (next.intent === 'horizontal') suppressTouchSequence.current = true;
      session.current = null;
      focusAnchor.current = null;
      clearVisual();
      return;
    }
    session.current = next;
    if (next.intent !== 'horizontal') return;
    const dx = originOffset.current + next.current.x - next.start.x;
    const destination = screenNeighbor(route, dx < 0 ? 1 : -1);
    if (!destination || reduced()) {
      if (panel.current) panel.current.style.transform = '';
      if (ghost.current) ghost.current.style.transform = '';
      for (const { node, transform } of headers.current) node.style.transform = transform;
      const indicator = barRef.current?.querySelector<HTMLElement>('.sol-nav-swipe-indicator');
      if (indicator) indicator.style.transform = '';
      setNeighbor(null);
      return;
    }
    setNeighbor(destination);
    const width = panel.current?.clientWidth ?? 0;
    const offset = Math.max(-width, Math.min(width, dx));
    if (panel.current) panel.current.style.transform = `translateX(${offset}px)`;
    const indicator = barRef.current?.querySelector<HTMLElement>('.sol-nav-swipe-indicator');
    if (indicator)
      indicator.style.transform = `translateX(${indicatorShift(offset, width, barRef.current?.clientWidth ?? 0)}px)`;
    for (const { node } of headers.current) node.style.transform = `translateX(${-offset}px)`;
    if (ghost.current)
      ghost.current.style.transform = `translateX(${offset + (dx < 0 ? width : -width)}px)`;
  }
  function finish(event: TouchEvent, cancelled = false) {
    const current = session.current;
    session.current = null;
    if (!current) {
      if (suppressTouchSequence.current) event.preventDefault();
      if (!event.touches.length || cancelled) suppressTouchSequence.current = false;
      focusAnchor.current = null;
      focusCancelled.current = false;
      clearVisual();
      return;
    }
    if (current.intent === 'horizontal') event.preventDefault();
    if (event.touches.length && current.intent === 'horizontal')
      suppressTouchSequence.current = true;
    if (cancelled || event.touches.length || event.changedTouches.length !== 1) {
      focusAnchor.current = null;
      settleBack();
      return;
    }
    const touch = event.changedTouches[0]!;
    const ended = moveScreenSwipe(current, { x: touch.clientX, y: touch.clientY });
    if (ended.intent === 'horizontal') event.preventDefault();
    if (navigationBlocked() || focusCancelled.current) {
      if (focusCancelled.current) suppressTouchSequence.current = true;
      focusAnchor.current = null;
      settleBack();
      return;
    }
    const width = panel.current?.clientWidth ?? 0;
    const direction = endScreenSwipe(ended, event.timeStamp, width, originOffset.current);
    const destination = direction ? screenNeighbor(route, direction) : null;
    if (!destination) {
      focusAnchor.current = null;
      settleBack();
      return;
    }
    event.preventDefault();
    // From here the session turns into the settle animation; focusAnchor stays armed for it.
    const focusAtRelease = document.activeElement;
    const navigate = () => {
      timer.current = null;
      focusAnchor.current = null;
      if (
        navigationBlocked() ||
        focusCancelled.current ||
        document.activeElement !== focusAtRelease
      ) {
        focusCancelled.current = false;
        clearVisual();
        return;
      }
      focusCancelled.current = false;
      clearVisual();
      restoreFocus.current = !!panel.current?.contains(document.activeElement);
      pendingAnnouncement.current = restoreFocus.current ? null : destination;
      onNavigate(destination);
    };
    if (reduced()) {
      navigate();
      return;
    }
    const easing = 'transform 180ms cubic-bezier(0.23, 1, 0.32, 1)';
    const indicator = barRef.current?.querySelector<HTMLElement>('.sol-nav-swipe-indicator');
    if (indicator) {
      indicator.style.transition = easing;
      indicator.style.transform = `translateX(${indicatorShift(-direction * width, width, barRef.current?.clientWidth ?? 0)}px)`;
    }
    if (panel.current) {
      panel.current.style.transition = easing;
      panel.current.style.transform = `translateX(${-direction * width}px)`;
    }
    for (const { node } of headers.current) {
      node.style.transition = easing;
      node.style.transform = `translateX(${direction * width}px)`;
    }
    if (ghost.current) {
      ghost.current.style.transition = easing;
      ghost.current.style.transform = 'translateX(0)';
    }
    timer.current = setTimeout(navigate, 180);
  }
  function settleBack() {
    if (!panel.current?.style.transform || reduced()) {
      clearVisual();
      return;
    }
    const offset = translateXFromMatrix(getComputedStyle(panel.current).transform);
    const easing = 'transform 180ms cubic-bezier(0.23, 1, 0.32, 1)';
    panel.current.style.transition = easing;
    panel.current.style.transform = 'translateX(0)';
    const indicator = barRef.current?.querySelector<HTMLElement>('.sol-nav-swipe-indicator');
    if (indicator) {
      indicator.style.transition = easing;
      indicator.style.transform = 'translateX(0)';
    }
    for (const { node } of headers.current) {
      node.style.transition = easing;
      node.style.transform = 'translateX(0)';
    }
    if (ghost.current) {
      ghost.current.style.transition = easing;
      ghost.current.style.transform = `translateX(${offset < 0 ? panel.current.clientWidth : -panel.current.clientWidth}px)`;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      clearVisual();
    }, 180);
  }
  settleRef.current = settleBack;
  const handlers = useRef({ start, move, finish });
  handlers.current = { start, move, finish };
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || !isEnabled) return;
    const onStart = (event: TouchEvent) => handlers.current.start(event);
    const onMove = (event: TouchEvent) => handlers.current.move(event);
    const onEnd = (event: TouchEvent) => handlers.current.finish(event);
    const onCancel = (event: TouchEvent) => handlers.current.finish(event, true);
    bar.addEventListener('touchstart', onStart, { passive: true });
    bar.addEventListener('touchmove', onMove, { passive: true });
    bar.addEventListener('touchend', onEnd, { passive: false });
    bar.addEventListener('touchcancel', onCancel, { passive: false });
    return () => {
      bar.removeEventListener('touchstart', onStart);
      bar.removeEventListener('touchmove', onMove);
      bar.removeEventListener('touchend', onEnd);
      bar.removeEventListener('touchcancel', onCancel);
    };
  }, [barRef, isEnabled]);
  return (
    <>
      <div
        className={isEnabled ? 'sol-screen-swipe-viewport' : undefined}
        style={isEnabled ? undefined : { display: 'contents' }}
      >
        <div
          ref={panel}
          className={isEnabled ? 'sol-screen-swipe-panel' : undefined}
          style={isEnabled ? undefined : { display: 'contents' }}
        >
          {children}
        </div>
        {isEnabled && (
          <div
            ref={ghost}
            className="sol-screen-swipe-preview"
            aria-hidden="true"
            inert
            style={{ visibility: neighbor ? 'visible' : 'hidden' }}
          >
            {neighbor ? (
              <ScreenSwipePreview
                tab={neighbor}
                label={label(neighbor)}
                data={previewData}
                unavailableLabel={t.t('nav.previewUnavailable')}
              />
            ) : null}
          </div>
        )}
      </div>
      {isEnabled && (
        <span className="sol-screen-swipe-live" role="status" aria-live="polite" aria-atomic="true">
          {announcement}
        </span>
      )}
    </>
  );
}
