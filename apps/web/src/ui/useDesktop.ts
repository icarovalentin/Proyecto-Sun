import { useSyncExternalStore } from 'react';

/** Desktop layout (AEscritorio.dc.html) from this width up; below it the phone layout (Main.dc.html). */
export const DESKTOP_QUERY = '(min-width: 960px)';

function subscribe(cb: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function snapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(DESKTOP_QUERY).matches;
}

export function useDesktop(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
