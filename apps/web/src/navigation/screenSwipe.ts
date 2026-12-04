import type { AppRoute } from '../routes';

// Follow the visible bottom menu, without wrapping at either end.
const SWIPE_TABS = ['resumen', 'finanzas', 'calendario', 'equipos', 'perfil'] as const;
export type SwipeTab = (typeof SWIPE_TABS)[number];
export type Point = { x: number; y: number };

/** Computed transforms use matrix/matrix3d; avoid relying on DOMMatrix in older WebViews. */
export function translateXFromMatrix(value: string): number {
  const match = /^(matrix|matrix3d)\(([^)]+)\)$/.exec(value);
  if (!match) return 0;
  const values = match[2]!.split(',').map(Number);
  const x = values[match[1] === 'matrix3d' ? 12 : 4];
  return typeof x === 'number' && Number.isFinite(x) ? x : 0;
}

export function screenNeighbor(route: AppRoute, direction: -1 | 1): SwipeTab | null {
  const index = SWIPE_TABS.findIndex((tab) => tab === route);
  if (index < 0) return null;
  return SWIPE_TABS[index + direction] ?? null;
}

export function screenSwipeIntent(
  start: Point,
  current: Point,
): 'pending' | 'horizontal' | 'vertical' {
  const dx = Math.abs(current.x - start.x);
  const dy = Math.abs(current.y - start.y);
  if (dy > 12 && dy > dx) return 'vertical';
  if (dx > 12 && dx >= dy * 1.5) return 'horizontal';
  return 'pending';
}

export function screenSwipeCommit(dx: number, elapsedMs: number, width: number): -1 | 0 | 1 {
  if (width <= 0 || elapsedMs < 0) return 0;
  const distance = Math.abs(dx);
  if (distance < width * 0.25 && !(distance >= 24 && distance / Math.max(elapsedMs, 1) >= 0.5))
    return 0;
  return dx < 0 ? 1 : -1;
}

export type SwipeSession = {
  start: Point;
  current: Point;
  startedAt: number;
  intent: 'pending' | 'horizontal' | 'vertical';
};

export function beginScreenSwipe(
  point: Point,
  time: number,
  viewportWidth: number,
): SwipeSession | null {
  if (point.x < 24 || point.x > viewportWidth - 24) return null;
  return { start: point, current: point, startedAt: time, intent: 'pending' };
}

export function moveScreenSwipe(session: SwipeSession, point: Point): SwipeSession {
  const intent =
    session.intent === 'pending' ? screenSwipeIntent(session.start, point) : session.intent;
  return { ...session, current: point, intent };
}

export function endScreenSwipe(
  session: SwipeSession,
  time: number,
  width: number,
  originOffset = 0,
): -1 | 0 | 1 {
  if (session.intent !== 'horizontal') return 0;
  return screenSwipeCommit(
    originOffset + session.current.x - session.start.x,
    time - session.startedAt,
    width,
  );
}
