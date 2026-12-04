import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { AppRoute } from '../routes';

/** Keeps document scroll per route in memory, with isolation across account identities. */
export function useRouteScroll(route: AppRoute, owner: string): (next: AppRoute) => void {
  const state = useRef<{
    owner: string;
    route: AppRoute;
    positions: Partial<Record<AppRoute, number>>;
  }>({ owner, route, positions: {} });
  useLayoutEffect(() => {
    const current = state.current;
    if (current.owner !== owner) {
      current.owner = owner;
      current.positions = {};
      current.route = route;
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (current.route !== route) {
      current.route = route;
      window.scrollTo({ top: current.positions[route] ?? 0, behavior: 'instant' });
    }
  }, [route, owner]);
  useEffect(() => {
    const onScroll = () => {
      const current = state.current;
      current.positions[current.route] = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return useCallback((next: AppRoute) => {
    const current = state.current;
    if (current.route !== next) current.positions[current.route] = window.scrollY;
  }, []);
}
