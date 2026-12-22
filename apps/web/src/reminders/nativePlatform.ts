import { Capacitor, registerPlugin } from '@capacitor/core';
import type { ReminderPermission, ReminderPlatform, ScheduledReminder } from './platform';

/** SunRemindersPlugin.java: system alarms, so a reminder shows with Sun closed. */
export interface SunRemindersPluginApi {
  permission(): Promise<{ state: string }>;
  request(): Promise<{ state: string }>;
  sync(options: { reminders: ScheduledReminder[] }): Promise<void>;
}

export interface NativeReminderEnv {
  plugin: SunRemindersPluginApi;
  /** Fires when the app comes back to the front (the person may have changed the setting). */
  onResume?: (listener: () => void) => () => void;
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
  const read = async (call: () => Promise<{ state: string }>): Promise<ReminderPermission> => {
    try {
      return normalize((await call()).state);
    } catch {
      return 'unsupported';
    }
  };

  return {
    permission: () => read(() => env.plugin.permission()),
    async request() {
      const state = await read(() => env.plugin.request());
      notify();
      return state;
    },
    async sync(reminders) {
      try {
        await env.plugin.sync({ reminders: reminders.map((r) => ({ ...r })) });
      } catch {
        // The next sync (any change of guardias or settings) tries again.
      }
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
  });
}
