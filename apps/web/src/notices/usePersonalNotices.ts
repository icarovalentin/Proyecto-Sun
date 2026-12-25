import { useCallback, useEffect, useState } from 'react';
import { useSun } from '../data/SunContext';
import {
  parsePersonalNotices,
  reconcilePersonalNotices,
  type PersonalNotice,
} from './personalNotices';

const KEY = 'notices:personal';

/**
 * The person's own notices, worked out from the calendar on this device. What was read is kept in
 * the account's own database, so a notice does not come back.
 */
export function usePersonalNotices(enabled: boolean): {
  notices: readonly PersonalNotice[];
  markRead: () => Promise<void>;
} {
  const { store, state } = useSun();
  const { guardias, institutions, today } = state;
  const [loaded, setLoaded] = useState<{ store: unknown; notices: PersonalNotice[] } | null>(null);

  /** One change at a time: two tabs, or a read during a sync, do not undo each other. */
  const update = useCallback(
    (change: (saved: PersonalNotice[]) => PersonalNotice[]) => {
      const { meta } = store.db;
      return store.db.transaction('rw', meta, async () => {
        const raw = (await meta.get(KEY))?.value;
        const next = change(parsePersonalNotices(raw));
        const value = JSON.stringify(next);
        if (value !== (raw ?? '[]')) await meta.put({ key: KEY, value });
        return next;
      });
    },
    [store],
  );

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    update((saved) =>
      reconcilePersonalNotices(saved, {
        guardias,
        institutions,
        today,
        now: new Date().toISOString(),
      }),
    ).then(
      (notices) => {
        if (current) setLoaded({ store, notices });
      },
      // Without storage there is nothing to show; the calendar works the same.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [enabled, update, store, guardias, institutions, today]);

  const markRead = useCallback(async () => {
    const notices = await update((saved) => saved.map((n) => ({ ...n, read: true })));
    setLoaded({ store, notices });
  }, [update, store]);

  return { notices: enabled && loaded?.store === store ? loaded.notices : [], markRead };
}
