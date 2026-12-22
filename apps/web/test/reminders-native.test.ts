import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  nativeReminderPlatform,
  type SunRemindersPluginApi,
} from '../src/reminders/nativePlatform';
import { getReminderPlatform, setReminderPlatform } from '../src/reminders/platform';

function fakePlugin(state = 'default'): SunRemindersPluginApi & { state: string } {
  const plugin = {
    state,
    permission: vi.fn(async () => ({ state: plugin.state })),
    request: vi.fn(async () => {
      plugin.state = 'granted';
      return { state: plugin.state };
    }),
    sync: vi.fn(async () => {}),
  };
  return plugin;
}

const reminder = {
  id: 7,
  at: Date.parse('2026-12-19T20:00:00Z'),
  title: 'Guardia en 2 horas',
  body: 'IPS · 19:00 → 07:00',
};

describe('V11-1 reminders in the Android app', () => {
  it('reads and asks for the permission through the plugin', async () => {
    const plugin = fakePlugin();
    const platform = nativeReminderPlatform({ plugin });
    const listener = vi.fn();
    platform.subscribe(listener);
    expect(await platform.permission()).toBe('default');
    expect(await platform.request()).toBe('granted');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('hands the whole list to the system alarms, replacing the old one', async () => {
    const plugin = fakePlugin('granted');
    const platform = nativeReminderPlatform({ plugin });
    await platform.sync([reminder]);
    await platform.sync([]);
    expect(plugin.sync).toHaveBeenNthCalledWith(1, { reminders: [reminder] });
    expect(plugin.sync).toHaveBeenNthCalledWith(2, { reminders: [] });
  });

  it('treats a missing or failing plugin as unsupported and keeps going', async () => {
    const plugin = fakePlugin();
    plugin.permission.mockRejectedValueOnce(new Error('not implemented'));
    plugin.sync.mockRejectedValueOnce(new Error('boom'));
    const platform = nativeReminderPlatform({ plugin });
    expect(await platform.permission()).toBe('unsupported');
    await expect(platform.sync([reminder])).resolves.toBeUndefined();
  });

  it('checks the permission again when the app comes back to the front', () => {
    let resume: (() => void) | null = null;
    const stop = vi.fn();
    const platform = nativeReminderPlatform({
      plugin: fakePlugin(),
      onResume: (fn) => {
        resume = fn;
        return stop;
      },
    });
    const listener = vi.fn();
    const unsubscribe = platform.subscribe(listener);
    resume!();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('uses the web platform outside the Android app', async () => {
    setReminderPlatform(null);
    const platform = getReminderPlatform();
    expect(['default', 'unsupported', 'granted', 'denied']).toContain(await platform.permission());
    setReminderPlatform(null);
  });

  it('registers the plugin and its receivers in the Android app', () => {
    const android = resolve(__dirname, '../android/app/src/main');
    const manifest = readFileSync(resolve(android, 'AndroidManifest.xml'), 'utf8');
    const activity = readFileSync(
      resolve(android, 'java/com/kodaapps/sun/MainActivity.java'),
      'utf8',
    );
    expect(activity).toContain('registerPlugin(SunRemindersPlugin.class)');
    expect(manifest).toContain('android.permission.POST_NOTIFICATIONS');
    expect(manifest).toContain('android.permission.RECEIVE_BOOT_COMPLETED');
    expect(manifest).toContain('.SunReminderReceiver');
    expect(manifest).toContain('android.intent.action.BOOT_COMPLETED');
    expect(manifest).not.toContain('SCHEDULE_EXACT_ALARM');
  });
});
