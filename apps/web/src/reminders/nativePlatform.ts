import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  ReminderPermission,
  ReminderPlatform,
  ReminderSyncOptions,
  ScheduledReminder,
} from './platform';

/** SunRemindersPlugin.java: system alarms, so a reminder shows with Sun closed. */
export interface SunRemindersPluginApi {
  permission(): Promise<{ state: string }>;
  request(): Promise<{ state: string }>;
  sync(options: { reminders: ScheduledReminder[]; owner?: string }): Promise<void>;
}

export interface NativeReminderEnv {
  plugin: SunRemindersPluginApi;
  /** Fires when the app comes back to the front (the person may have changed the setting). */
  onResume?: (listener: () => void) => () => void;
  /** Reports plugin failures instead of swallowing them. */
  onError?: (error: unknown) => void;
}

function normalize(value: string | undefined): ReminderPermission {
  return value === 'granted' || value === 'denied' || value === 'default' ? value : 'unsupported';
}

export function nativeReminderPlatform(env: NativeReminderEnv): ReminderPlatform {
  const listeners = new Set<() => void>();
  let unsubscribeResume: (() => void) | null = null;
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const report = (error: unknown) => {
    env.onError?.(error);
  };
  const read = async (call: () => Promise<{ state: string }>): Promise<ReminderPermission> => {
    try {
      return normalize((await call()).state);
    } catch (error) {
      report(error);
      return 'unsupported';
    }
  };

  // The bridge does not guarantee call order. Keep one plugin write in flight and let a newer
  // sync replace a pending one, so a late account-A list can never overwrite account B.
  let writes: {
    task: () => Promise<void>;
    waiters: { resolve: () => void; reject: (e: unknown) => void }[];
  } | null = null;
  let draining = false;
  let asking: Promise<ReminderPermission> | null = null;
  const drain = async () => {
    if (draining) return;
    draining = true;
    try {
      while (writes) {
        const batch = writes;
        writes = null;
        try {
          await batch.task();
          for (const waiter of batch.waiters) waiter.resolve();
        } catch (error) {
          report(error);
          for (const waiter of batch.waiters) waiter.reject(error);
        }
      }
    } finally {
      draining = false;
    }
  };

  return {
    native: true,
    permission: () => read(() => env.plugin.permission()),
    // The reminders and the team notices may ask at the same moment: Android gets one question.
    request() {
      asking ??= read(() => env.plugin.request()).then((state) => {
        asking = null;
        notify();
        return state;
      });
      return asking;
    },
    sync(reminders: readonly ScheduledReminder[], options?: ReminderSyncOptions) {
      const task = () =>
        env.plugin.sync({
          reminders: reminders.map((r) => ({ ...r })),
          ...(options?.owner ? { owner: options.owner } : {}),
        });
      return new Promise<void>((resolve, reject) => {
        if (writes) {
          // sync() replaces the whole list: the newest call makes the pending one obsolete.
          writes.task = task;
          writes.waiters.push({ resolve, reject });
        } else {
          writes = { task, waiters: [{ resolve, reject }] };
        }
        void drain();
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1 && env.onResume) unsubscribeResume = env.onResume(notify);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          unsubscribeResume?.();
          unsubscribeResume = null;
        }
      };
    },
  };
}

function onDocumentVisible(listener: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = () => {
    if (document.visibilityState === 'visible') listener();
  };
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}

/** The Android platform when Sun runs as the installed app, otherwise null (web is used). */
export function defaultNativeReminderPlatform(): ReminderPlatform | null {
  // The plugin ships inside the same APK as these web files; if a call ever fails the wrapper
  // reports 'unsupported' and keeps going.
  if (Capacitor.getPlatform() !== 'android') return null;
  return nativeReminderPlatform({
    plugin: registerPlugin<SunRemindersPluginApi>('SunReminders'),
    onResume: onDocumentVisible,
    onError: (error) => {
      console.warn('Sun reminders:', error);
    },
  });
}
