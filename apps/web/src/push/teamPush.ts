import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useEffect, useRef, useState } from 'react';
import { useSun } from '../data/SunContext';
import type { MyNotice } from '../equipos/Notices';
import { getReminderPlatform } from '../reminders/platform';
import { useReminderPermission } from '../reminders/ReminderScheduler';

/** SunPushPlugin.java: the team notices that reach the phone with Sun closed (EX-48). */
export interface SunPushPluginApi {
  /** False in a build without Firebase; then nothing about this shows. */
  status(): Promise<{ available: boolean }>;
  /** Whose notices show on this phone; empty for nobody. */
  setOwner(options: { owner: string }): Promise<void>;
  /** Joins Firebase and gives this phone's code. */
  register(): Promise<{ device: string }>;
  /** The notice that was tapped, once. */
  takeOpened(): Promise<{ target?: string; owner?: string }>;
  addListener(event: 'opened', listener: () => void): Promise<PluginListenerHandle>;
}

let plugin: SunPushPluginApi | null | undefined;

export function getPushPlugin(): SunPushPluginApi | null {
  if (plugin === undefined) {
    plugin =
      Capacitor.getPlatform() === 'android' ? registerPlugin<SunPushPluginApi>('SunPush') : null;
  }
  return plugin;
}

export function setPushPlugin(next: SunPushPluginApi | null | undefined): void {
  plugin = next;
}

/** A plugin that is missing or older than this code fails as a promise, never while rendering. */
const call = <T>(run: () => Promise<T>): Promise<T> => Promise.resolve().then(run);

/**
 * Tells the phone which account is open, so a notice for a previous one never shows. The server
 * already forgets a phone when its session ends; this covers signing out without internet.
 */
export function TeamPushOwner({ api = getPushPlugin() }: { api?: SunPushPluginApi | null }) {
  const { state, store, auth } = useSun();
  const userId = auth.user?.id ?? null;
  let owner: string | null = null;
  if (!auth.loading) {
    if (!userId) owner = '';
    else if (state.ready && store.db.accountId === userId) {
      owner = state.prefs.teamPushOff ? '' : userId;
    }
  }
  useEffect(() => {
    if (api && owner !== null) {
      void call(() => api.setOwner({ owner })).catch(() => undefined);
    }
  }, [api, owner]);
  return null;
}

export interface TeamPush {
  on: boolean;
  /** Android has the notifications of Sun turned off; only its settings can change that. */
  blocked: boolean;
  set: (on: boolean) => void;
}

/**
 * Joins this phone to the team notices of the open account, or takes it out. Null where there is
 * nothing to offer: the web, a build without Firebase, or a person without teams.
 */
export function useTeamPush(
  { signedIn, hasTeams }: { signedIn: boolean; hasTeams: boolean },
  api: SunPushPluginApi | null = getPushPlugin(),
): TeamPush | null {
  const { store, state, auth } = useSun();
  const platform = getReminderPlatform();
  const [permission, refreshPermission, permissionLoaded] = useReminderPermission(platform);
  const [available, setAvailable] = useState(false);
  const client = auth.client;
  const userId = auth.user?.id ?? null;
  const off = state.prefs.teamPushOff === true;
  const offered = available && signedIn && hasTeams;

  useEffect(() => {
    if (!api) return;
    let active = true;
    void call(() => api.status()).then(
      (s) => active && setAvailable(s.available),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [api]);

  // Android asks once, when there is a team to hear from. The reminders share the same permission
  // and may have asked before.
  const ask = offered && !off && permissionLoaded && permission === 'default';
  const askNow = ask && !state.prefs.reminderAsked;
  useEffect(() => {
    if (!askNow) return;
    void store
      .savePrefs({ reminderAsked: true })
      .then(() => platform.request())
      .then(refreshPermission, refreshPermission);
  }, [askNow, store, platform, refreshPermission]);

  // Once each time the app opens, because Firebase may change the code of the phone.
  const wanted =
    !api || !offered || !userId ? null : off ? 'out' : permission === 'granted' ? 'in' : null;
  useEffect(() => {
    if (!api || !client || !wanted) return;
    let active = true;
    let busy = false;
    let done = false;
    const run = async () => {
      if (busy || done || navigator.onLine === false) return;
      busy = true;
      try {
        const device = wanted === 'in' ? (await api.register()).device : null;
        if (!active) return;
        const { error } = await client.rpc('sun_push_device', { p_device: device });
        done = !error;
      } catch {
        // Without internet or Google Play: the next time the app comes back tries again.
      } finally {
        busy = false;
      }
    };
    const retry = () => {
      if (document.visibilityState === 'visible') void run();
    };
    void run();
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    return () => {
      active = false;
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [api, client, userId, wanted]);

  if (!offered) return null;
  return {
    on: !off && permission === 'granted',
    blocked: permission === 'denied' || permission === 'unsupported',
    set: (on) => {
      void store.savePrefs({ teamPushOff: !on });
      if (on && permission === 'default') {
        void platform.request().then(refreshPermission, refreshPermission);
      }
    },
  };
}

function parseOpened(target: string): MyNotice | null {
  try {
    const { teamId, kind, data } = JSON.parse(target) as MyNotice;
    if (typeof teamId !== 'string' || typeof data !== 'object' || data === null) return null;
    const { date, startsAt } = data;
    return {
      id: '',
      teamId,
      kind,
      createdAt: '',
      read: false,
      data: {
        ...(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && { date }),
        ...(typeof startsAt === 'string' && !Number.isNaN(Date.parse(startsAt)) && { startsAt }),
      },
    };
  } catch {
    return null;
  }
}

/** Opens what a tapped notification talks about, once the app can show it. */
export function useOpenedPush(
  open: (notice: MyNotice) => void,
  userId: string | null,
  enabled: boolean,
  api: SunPushPluginApi | null = getPushPlugin(),
): void {
  const go = useRef(open);
  go.current = open;
  useEffect(() => {
    if (!api || !enabled || !userId) return;
    const check = () => {
      void call(() => api.takeOpened()).then(
        ({ target, owner }) => {
          const notice = target && owner === userId ? parseOpened(target) : null;
          if (notice) go.current(notice);
        },
        () => undefined,
      );
    };
    check();
    // Tapped with Sun already in front: nothing becomes visible, so the plugin says it.
    const listener = call(() => api.addListener('opened', check)).catch(() => null);
    return () => {
      void listener.then((l) => l?.remove()).catch(() => undefined);
    };
  }, [api, enabled, userId]);
}
