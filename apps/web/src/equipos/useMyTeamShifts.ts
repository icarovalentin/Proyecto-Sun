import { useEffect, useState } from 'react';
import { useSun } from '../data/SunContext';
import { equiposV2Enabled } from '../routes';
import type { MyTeamShift } from './equiposClient';

const CACHE_KEY = 'equipos:myShifts';
const CHANGED_EVENT = 'sun:team-shifts-changed';
const NONE: readonly MyTeamShift[] = [];

function isMyTeamShift(value: unknown): value is MyTeamShift {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    ['id', 'teamId', 'teamName', 'role', 'startsAt', 'endsAt'].every(
      (key) => typeof s[key] === 'string',
    ) && typeof s.amount === 'number'
  );
}

export function parseMyTeamShifts(value: unknown): MyTeamShift[] {
  return Array.isArray(value) ? value.filter(isMyTeamShift) : [];
}

/** Asks every open copy of the list again, after this person changed a team. */
export function announceTeamShiftsChanged(): void {
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

/**
 * My guardias from every team, for the personal calendar. The last answer stays in the account's
 * own database, so they show offline and go away with the account's data.
 */
export function useMyTeamShifts(enabled = equiposV2Enabled): readonly MyTeamShift[] {
  return useMyTeamShiftsState(enabled).shifts;
}

/** The same list, and whether the copy kept in this device was already read. */
export function useMyTeamShiftsState(enabled = equiposV2Enabled): {
  shifts: readonly MyTeamShift[];
  settled: boolean;
} {
  const { store, state, auth } = useSun();
  const client = auth.client;
  const userId = auth.user?.id ?? null;
  const [loaded, setLoaded] = useState<{ userId: string; shifts: MyTeamShift[] } | null>(null);
  const [cacheReadFor, setCacheReadFor] = useState<string | null>(null);
  const ready = state.ready;
  const active = enabled && Boolean(client) && userId !== null && store.db.accountId === userId;

  useEffect(() => {
    if (!enabled || !client || !userId || !ready || store.db.accountId !== userId) return;
    let mounted = true;
    let answered = false;
    const show = (shifts: MyTeamShift[]) => {
      if (mounted) setLoaded({ userId, shifts });
    };
    void store.db.meta
      .get(CACHE_KEY)
      .then((item) => {
        if (item && !answered) show(parseMyTeamShifts(JSON.parse(String(item.value))));
      })
      // An unreadable copy is replaced by the next answer.
      .catch(() => undefined)
      .then(() => {
        if (mounted) setCacheReadFor(userId);
      });
    const refresh = async () => {
      if (navigator.onLine === false) return;
      const { data, error } = await client.rpc('sun_my_team_shifts');
      if (!mounted || error) return;
      answered = true;
      const shifts = parseMyTeamShifts(data);
      show(shifts);
      await store.db.meta.put({ key: CACHE_KEY, value: JSON.stringify(shifts) });
    };
    const run = () => void refresh().catch(() => undefined);
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    run();
    window.addEventListener('online', run);
    window.addEventListener(CHANGED_EVENT, run);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted = false;
      window.removeEventListener('online', run);
      window.removeEventListener(CHANGED_EVENT, run);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, client, userId, ready, store]);

  return {
    shifts: enabled && loaded && loaded.userId === userId ? loaded.shifts : NONE,
    settled: !active || cacheReadFor === userId,
  };
}
