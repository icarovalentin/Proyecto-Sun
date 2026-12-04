import { useCallback, useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react';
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
  children: ReactNode;
};

/** Gesture surface is separate from the content, so controls and nested gestures keep priority. */
export function ScreenSwipeRegion({ route, onNavigate, t, children, previewData }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const session = useRef<SwipeSession | null>(null);
  const originOffset = useRef(0);
  const headers = useRef<Array<{ node: HTMLElement; transform: string; transition: string }>>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoreFocus = useRef(false);
  const [neighbor, setNeighbor] = useState<SwipeTab | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const isEnabled = route === 'finanzas' || route === 'calendario' || route === 'equipos';
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const label = useCallback(
    (tab: SwipeTab) => t.t(tab === 'finanzas' ? 'nav.finanzasShort' : `nav.${tab}`),
    [t],
  );

  function clearVisual() {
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
    setNeighbor(null);
  }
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
    if (restoreFocus.current) {
      restoreFocus.current = false;
      const heading = panel.current?.querySelector<HTMLElement>('h1');
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      } else if (route === 'finanzas' || route === 'calendario' || route === 'equipos') {
        setAnnouncement(label(route));
      }
    }
  }, [route, label]);

  function start(event: TouchEvent<HTMLDivElement>) {
    if (
      !isEnabled ||
      event.touches.length !== 1 ||
      document.querySelector('[role="dialog"][aria-modal="true"]') ||
      isPageFormDirty(document)
    )
      return;
    const touch = event.touches[0]!;
    const initial = beginScreenSwipe(
      { x: touch.clientX, y: touch.clientY },
      event.timeStamp,
      window.innerWidth,
    );
    if (!initial) return;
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
  function move(event: TouchEvent<HTMLDivElement>) {
    if (!session.current || event.touches.length !== 1) {
      session.current = null;
      clearVisual();
      return;
    }
    const touch = event.touches[0]!;
    const next = moveScreenSwipe(session.current, { x: touch.clientX, y: touch.clientY });
    session.current = next;
    if (next.intent !== 'horizontal') return;
    const dx = originOffset.current + next.current.x - next.start.x;
    const destination = screenNeighbor(route, dx < 0 ? 1 : -1);
    if (!destination || reduced()) {
      if (panel.current) panel.current.style.transform = '';
      if (ghost.current) ghost.current.style.transform = '';
      for (const { node, transform } of headers.current) node.style.transform = transform;
      setNeighbor(null);
      return;
    }
    setNeighbor(destination);
    const width = panel.current?.clientWidth ?? 0;
    const offset = Math.max(-width, Math.min(width, dx));
    if (panel.current) panel.current.style.transform = `translateX(${offset}px)`;
    for (const { node } of headers.current) node.style.transform = `translateX(${-offset}px)`;
    if (ghost.current)
      ghost.current.style.transform = `translateX(${offset + (dx < 0 ? width : -width)}px)`;
  }
  function finish(event: TouchEvent<HTMLDivElement>, cancelled = false) {
    const current = session.current;
    session.current = null;
    if (!current) {
      clearVisual();
      return;
    }
    if (cancelled || event.touches.length || event.changedTouches.length !== 1) {
      settleBack();
      return;
    }
    const touch = event.changedTouches[0]!;
    const ended = moveScreenSwipe(current, { x: touch.clientX, y: touch.clientY });
    const width = panel.current?.clientWidth ?? 0;
    const direction = endScreenSwipe(ended, event.timeStamp, width, originOffset.current);
    const destination = direction ? screenNeighbor(route, direction) : null;
    if (!destination) {
      settleBack();
      return;
    }
    event.preventDefault();
    const navigate = () => {
      timer.current = null;
      clearVisual();
      restoreFocus.current = !!panel.current?.contains(document.activeElement);
      setAnnouncement(restoreFocus.current ? '' : label(destination));
      onNavigate(destination);
    };
    if (reduced()) {
      navigate();
      return;
    }
    const easing = 'transform 180ms cubic-bezier(0.23, 1, 0.32, 1)';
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
  if (!isEnabled) return <>{children}</>;
  return (
    <>
      <div
        className="sol-screen-swipe-handle"
        aria-hidden="true"
        onTouchStart={start}
        onTouchMove={move}
        onTouchEnd={(event) => finish(event)}
        onTouchCancel={(event) => finish(event, true)}
      >
        <span>‹</span>
        <span className="sol-screen-swipe-grip" />
        <span>›</span>
      </div>
      <div className="sol-screen-swipe-viewport">
        <div ref={panel} className="sol-screen-swipe-panel">
          {children}
        </div>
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
      </div>
      <span className="sol-screen-swipe-live" role="status" aria-live="polite">
        {announcement}
      </span>
    </>
  );
}
