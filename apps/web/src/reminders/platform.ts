/** V11-1: where reminders are delivered. Web uses the Notification API while the app is open. */
export type ReminderPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export interface ScheduledReminder {
  /** Stable positive int (one per guardia). */
  id: number;
  /** Epoch milliseconds when it should show. */
  at: number;
  title: string;
  body: string;
}

export interface ReminderPlatform {
  permission(): Promise<ReminderPermission>;
  /** Asks the user; call it from a click. */
  request(): Promise<ReminderPermission>;
  /** Replaces every pending reminder with this list. */
  sync(reminders: readonly ScheduledReminder[]): Promise<void>;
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

/** Timers further than this are left for the next sync (browsers throttle long timers). */
export const WEB_TIMER_WINDOW_MS = 24 * 60 * 60 * 1000;

function normalize(value: string): ReminderPermission {
  return value === 'granted' || value === 'denied' ? value : 'default';
}

export function webReminderPlatform(env: WebReminderEnv = defaultWebEnv()): ReminderPlatform {
  const now = env.now ?? (() => Date.now());
  const setT = env.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearT = env.clearTimeout ?? ((h) => globalThis.clearTimeout(h as number));
  const timers: unknown[] = [];
  const listeners = new Set<() => void>();

  const current = (): ReminderPermission =>
    env.Notification ? normalize(env.Notification.permission) : 'unsupported';

  const show = async (r: ScheduledReminder) => {
    if (current() !== 'granted' || !env.Notification) return;
    const options = { body: r.body, tag: `sun-guardia-${r.id}`, icon: '/icon-192.png' };
    try {
      const reg = env.getRegistration ? await env.getRegistration() : undefined;
      if (reg) {
        await reg.showNotification(r.title, options);
        return;
      }
    } catch {
      // Fall through to the page-level notification.
    }
    try {
      new env.Notification(r.title, options);
    } catch {
      // Some browsers (Android Chrome) only allow notifications from a service worker.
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
      for (const handle of timers.splice(0)) clearT(handle);
      const t0 = now();
      for (const r of reminders) {
        const delay = r.at - t0;
        if (delay <= 0 || delay > WEB_TIMER_WINDOW_MS) continue;
        timers.push(setT(() => void show(r), delay));
      }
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

/** The platform in use (web by default; the Android plugin replaces it). */
export function getReminderPlatform(): ReminderPlatform {
  active ??= webReminderPlatform();
  return active;
}

export function setReminderPlatform(platform: ReminderPlatform | null): void {
  active = platform;
}
