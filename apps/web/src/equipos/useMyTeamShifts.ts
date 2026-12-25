import { useEffect, useState } from 'react';
import { useSun } from '../data/SunContext';
import { equiposV2Enabled } from '../routes';
import type { MyTeamShift } from './equiposClient';

const CACHE_KEY = 'equipos:myShifts';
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

/**
 * My guardias from every team, for the personal calendar. The last answer stays in the account's
 * own database, so they show offline and go away with the account's data.
 */
export function useMyTeamShifts(enabled = equiposV2Enabled): readonly MyTeamShift[] {
  const { store, state, auth } = useSun();
  const client = auth.client;
  const userId = auth.user?.id ?? null;
  const [loaded, setLoaded] = useState<{ userId: string; shifts: MyTeamShift[] } | null>(null);
  const ready = state.ready;

  useEffect(() => {
    if (!enabled || !client || !userId || !ready || store.db.accountId !== userId) return;
    let active = true;
    let answered = false;
    const show = (shifts: MyTeamShift[]) => {
      if (active) setLoaded({ userId, shifts });
    };
    void store.db.meta.get(CACHE_KEY).then(
      (item) => {
        if (!item || answered) return;
        try {
          show(parseMyTeamShifts(JSON.parse(String(item.value))));
        } catch {
          // An unreadable copy is replaced by the next answer.
        }
      },
      () => undefined,
    );
    const refresh = async () => {
      if (navigator.onLine === false) return;
      const { data, error } = await client.rpc('sun_my_team_shifts');
      if (!active || error) return;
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
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, client, userId, ready, store]);

  return enabled && loaded && loaded.userId === userId ? loaded.shifts : NONE;
}
