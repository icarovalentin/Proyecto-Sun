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
  const focusAtStart = useRef<Element | null>(null);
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
   * Focus may legitimately move onto the bar itself when a finger lands on a link, so only a
   * move anywhere else counts as leaving the gesture. Anything outside the bar cancels: a
   * keyboard user tabbing away mid-gesture must never trigger a swipe navigation.
   */
  const focusLeftGesture = useCallback(
    (startedFocus: Element | null) => {
      const active = document.activeElement;
      if (!active) return true;
      if (active === startedFocus) return false;
      return !barRef.current?.contains(active);
    },
    [barRef],
  );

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

  function start(event: TouchEvent) {
    if (event.touches.length !== 1) {
      if (session.current?.intent === 'horizontal') suppressTouchSequence.current = true;
      session.current = null;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      focusAtStart.current = null;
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
    focusAtStart.current = document.activeElement;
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
        indicator.style.transform = `translateX(${offset * 0.18}px)`;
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
      focusAtStart.current = null;
      clearVisual();
      return;
    }
    const touch = event.touches[0]!;
    const next = moveScreenSwipe(session.current, { x: touch.clientX, y: touch.clientY });
    if (navigationBlocked() || focusLeftGesture(focusAtStart.current)) {
      if (next.intent === 'horizontal') suppressTouchSequence.current = true;
      session.current = null;
      focusAtStart.current = null;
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
    if (indicator) indicator.style.transform = `translateX(${offset * 0.18}px)`;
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
      focusAtStart.current = null;
      clearVisual();
      return;
    }
    const startedFocus = focusAtStart.current;
    focusAtStart.current = null;
    if (current.intent === 'horizontal') event.preventDefault();
    if (event.touches.length && current.intent === 'horizontal')
      suppressTouchSequence.current = true;
    if (cancelled || event.touches.length || event.changedTouches.length !== 1) {
      settleBack();
      return;
    }
    const touch = event.changedTouches[0]!;
    const ended = moveScreenSwipe(current, { x: touch.clientX, y: touch.clientY });
    if (ended.intent === 'horizontal') event.preventDefault();
    const focusMoved = focusLeftGesture(startedFocus);
    if (navigationBlocked() || focusMoved) {
      if (focusMoved) suppressTouchSequence.current = true;
      settleBack();
      return;
    }
    const width = panel.current?.clientWidth ?? 0;
    const direction = endScreenSwipe(ended, event.timeStamp, width, originOffset.current);
    const destination = direction ? screenNeighbor(route, direction) : null;
    if (!destination) {
      settleBack();
      return;
    }
    event.preventDefault();
    const focusAtRelease = document.activeElement;
    const navigate = () => {
      timer.current = null;
      if (navigationBlocked() || document.activeElement !== focusAtRelease) {
        clearVisual();
        return;
      }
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
      indicator.style.transform = `translateX(${-direction * width * 0.18}px)`;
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
