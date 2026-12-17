import { useEffect } from 'react';
import type { SunStore } from './store';

/** How often an open app checks whether the day changed. */
export const DAY_ROLLOVER_CHECK_MS = 60_000;

/**
 * Keeps `state.today` right when the app stays open past midnight: checks once a minute and
 * whenever the app comes back to the foreground, and reloads only if the day really changed.
 */
export function useDayRollover(store: Pick<SunStore, 'refreshIfDayChanged'>): void {
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'hidden') return;
      void store.refreshIfDayChanged()?.catch(() => {});
    };
    const timer = window.setInterval(check, DAY_ROLLOVER_CHECK_MS);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [store]);
}
