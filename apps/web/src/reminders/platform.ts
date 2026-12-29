import { defaultNativeReminderPlatform } from './nativePlatform';

/** V11-1: where reminders are delivered. Web uses the Notification API while the app is open. */
export type ReminderPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export interface ScheduledReminder {
  /** Stable positive int (one per guardia and lead). */
  id: number;
  /** Epoch milliseconds when it should show. */
  at: number;
  title: string;
  body: string;
}

export interface ReminderSyncOptions {
  /** Account that owns this list; native alarms from another owner are never shown. */
  owner?: string;
}

export interface ReminderPlatform {
  /** True when reminders are delivered by the Android app instead of the browser. */
  readonly native?: boolean;
  permission(): Promise<ReminderPermission>;
  /** Asks the user; call it from a click. */
  request(): Promise<ReminderPermission>;
  /** Replaces every pending reminder with this list. */
  sync(reminders: readonly ScheduledReminder[], options?: ReminderSyncOptions): Promise<void>;
  /** Called when the permission may have changed; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

interface NotificationLike {
  permission: string;
  requestPermission(): Promise<string>;
  new (title: string, options?: { body?: string; tag?: string; icon?: string }): unknown;
}

interface RegistrationLike {
  showNotification(
    title: string,
    options?: { body?: string; tag?: string; icon?: string },
  ): Promise<void>;
}

export interface WebReminderEnv {
  Notification?: NotificationLike;
  getRegistration?: () => Promise<RegistrationLike | undefined>;
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

/**
 * Timers are armed only this far ahead (browsers throttle or drop very long timers). Reminders
 * further out are kept and re-armed by a wake-up timer when they enter the window, so a
 * guardia three days away still gets its reminder while the app stays open.
 */
export const WEB_TIMER_WINDOW_MS = 24 * 60 * 60 * 1000;

function normalize(value: string): ReminderPermission {
  return value === 'granted' || value === 'denied' ? value : 'default';
}

export function webReminderPlatform(env: WebReminderEnv = defaultWebEnv()): ReminderPlatform {
  const now = env.now ?? (() => Date.now());
  const setT = env.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearT = env.clearTimeout ?? ((h) => globalThis.clearTimeout(h as number));
  const timers: unknown[] = [];
  let pending: readonly ScheduledReminder[] = [];
  let wake: unknown = null;
  const listeners = new Set<() => void>();

  const current = (): ReminderPermission =>
    env.Notification ? normalize(env.Notification.permission) : 'unsupported';

  const show = async (r: ScheduledReminder, schedule: readonly ScheduledReminder[]) => {
    // sync replaces the array even when the next account uses the same reminder IDs.
    const valid = () => pending === schedule && current() === 'granted';
    if (!valid() || !env.Notification) return;
    const options = { body: r.body, tag: `sun-guardia-${r.id}`, icon: '/icon-192.png' };
    try {
      const reg = env.getRegistration ? await env.getRegistration() : undefined;
      if (reg) {
        if (!valid()) return;
        await reg.showNotification(r.title, options);
        return;
      }
    } catch {
      // Fall through to the page-level notification.
    }
    try {
      if (!valid()) return;
      new env.Notification(r.title, options);
    } catch {
      // Some browsers (Android Chrome) only allow notifications from a service worker.
    }
  };

  const arm = () => {
    for (const handle of timers.splice(0)) clearT(handle);
    if (wake !== null) clearT(wake);
    wake = null;
    const t0 = now();
    let nextEntry = Number.POSITIVE_INFINITY;
    const schedule = pending;
    for (const r of schedule) {
      const delay = r.at - t0;
      if (delay <= 0) continue;
      if (delay > WEB_TIMER_WINDOW_MS) {
        nextEntry = Math.min(nextEntry, delay - WEB_TIMER_WINDOW_MS);
        continue;
      }
      timers.push(setT(() => void show(r, schedule), delay));
    }
    if (Number.isFinite(nextEntry)) {
      wake = setT(arm, Math.min(nextEntry + 1000, WEB_TIMER_WINDOW_MS));
    }
  };

  return {
    permission: async () => current(),
    async request() {
      if (!env.Notification) return 'unsupported';
      if (current() !== 'default') return current();
      try {
        await env.Notification.requestPermission();
      } catch {
        // Older Safari uses a callback; the permission is read again below.
      }
      for (const listener of listeners) listener();
      return current();
    },
    async sync(reminders) {
      pending = [...reminders];
      arm();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function defaultWebEnv(): WebReminderEnv {
  const g = globalThis as unknown as {
    Notification?: NotificationLike;
    navigator?: { serviceWorker?: { getRegistration(): Promise<RegistrationLike | undefined> } };
  };
  const sw = g.navigator?.serviceWorker;
  return {
    Notification: typeof g.Notification === 'function' ? g.Notification : undefined,
    getRegistration: sw ? () => sw.getRegistration() : undefined,
  };
}

let active: ReminderPlatform | null = null;

/** The platform in use: system alarms in the Android app, the Notification API on the web. */
export function getReminderPlatform(): ReminderPlatform {
  active ??= defaultNativeReminderPlatform() ?? webReminderPlatform();
  return active;
}

export function setReminderPlatform(platform: ReminderPlatform | null): void {
  active = platform;
}
