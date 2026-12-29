import { useEffect } from 'react';
import { useSun } from '../data/SunContext';
import { refreshPersonalPlan } from './personalPlan';

/** Keeps the personal plan up to date: when the app opens, comes back to the front or reconnects. */
export function PersonalPlanSync() {
  const { client, user } = useSun().auth;
  const userId = user?.id;
  useEffect(() => {
    if (!client || !userId) return;
    let last = 0;
    const refresh = () => {
      if (document.visibilityState === 'hidden' || Date.now() - last < 60_000) return;
      last = Date.now();
      refreshPersonalPlan(client).catch(() => {
        last = 0;
      });
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [client, userId]);
  return null;
}
