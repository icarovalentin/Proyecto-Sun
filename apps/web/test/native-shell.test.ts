import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { retireServiceWorker } from '../src/pwa/nativeShell';

const read = (path: string) => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8');

it('the Android app removes the service worker and only the cached screens', async () => {
  const unregister = vi.fn(async () => true);
  const remove = vi.fn(async () => true);
  await retireServiceWorker(
    { getRegistrations: async () => [{ unregister } as unknown as ServiceWorkerRegistration] },
    { keys: async () => ['sun-shell-old', 'sun-auth-pending'], delete: remove },
  );
  expect(unregister).toHaveBeenCalledOnce();
  expect(remove.mock.calls).toEqual([['sun-shell-old']]);
});

it('clears the old screens before the WebView opens', () => {
  const activity = read('android/app/src/main/java/com/kodaapps/sun/MainActivity.java');
  const removal = activity.indexOf('SunOldScreens.removeOnce(');
  expect(removal).toBeGreaterThan(-1);
  expect(removal).toBeLessThan(activity.indexOf('super.onCreate('));
});

it('inside the Android app the worker retires itself and stores nothing', async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const unregister = vi.fn(async () => true);
  const skipWaiting = vi.fn(async () => undefined);
  const open = vi.fn();
  runInNewContext(read('public/sw.js'), {
    self: {
      location: { origin: 'https://localhost' },
      addEventListener: (name: string, fn: (event: unknown) => void) => (handlers[name] = fn),
      skipWaiting,
      registration: { unregister },
    },
    caches: { open, match: async () => undefined },
    URL,
    fetch: vi.fn(),
  });
  const run = async (name: string) => {
    let pending: unknown;
    handlers[name]!({ waitUntil: (promise: unknown) => (pending = promise) });
    await pending;
  };
  await run('install');
  await run('activate');
  expect(skipWaiting).toHaveBeenCalledOnce();
  expect(unregister).toHaveBeenCalledOnce();
  const respondWith = vi.fn();
  handlers.fetch!({
    request: { method: 'GET', mode: 'navigate', url: 'https://localhost/' },
    respondWith,
  });
  expect(respondWith).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});
