import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

describe('built offline worker', () => {
  it('precaches the complete build, opens offline, and leaves old clients and unrelated caches alone', async () => {
    const assets = ['app-old.js', 'lazy-old.js', 'app-old.css'];
    const worker = (await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'))
      .replace('__SUN_CACHE_VERSION__', 'current')
      .replace(
        '/*__SUN_SHELL__*/ []',
        JSON.stringify(['/index.html', ...assets.map((file) => '/assets/' + file)]),
      );
    type WorkerEvent = {
      waitUntil?: (promise: Promise<unknown>) => void;
      respondWith?: (promise: Promise<unknown>) => void;
      request?: { method: string; mode: string; url: string };
    };
    const handlers: Record<string, (event: WorkerEvent) => void> = {};
    const stored = new Map<string, Response>();
    const deleted: string[] = [];
    let pending: Promise<unknown> = Promise.resolve();
    const cache = {
      addAll: vi.fn(async (files: string[]) => {
        for (const file of files) {
          stored.set(file, new Response(file));
        }
      }),
      match: vi.fn(async (key: string) => stored.get(key)),
      put: vi.fn(async (key: string, response: Response) => void stored.set(key, response)),
    };
    const network = vi.fn(async () => {
      throw new Error('offline');
    });
    const claim = vi.fn();
    const skipWaiting = vi.fn();
    const self = {
      location: { origin: 'https://sun.test' },
      addEventListener: (name: string, fn: (event: WorkerEvent) => void) => {
        handlers[name] = fn;
      },
      skipWaiting,
      clients: { claim },
    };
    const caches = {
      open: vi.fn(async () => cache),
      keys: async () => [
        'unrelated-data',
        'sun-shell-retired',
        'sun-shell-v0',
        'sun-shell-v1',
        'sun-shell-current',
      ],
      delete: async (key: string) => {
        deleted.push(key);
      },
    };
    runInNewContext(worker, { self, caches, URL, fetch: network });
    handlers.install!({
      waitUntil: (promise: Promise<unknown>) => {
        pending = promise;
      },
    });
    await pending;
    expect(cache.addAll).toHaveBeenCalledOnce();
    expect(stored.has('/index.html')).toBe(true);
    for (const file of assets) {
      expect(stored.has('/assets/' + file)).toBe(true);
    }
    expect(worker).not.toContain('__SUN_CACHE_VERSION__');
    // Activate after a complete precache: legacy clients stay open, while v2+ guards safe reloads.
    expect(skipWaiting).toHaveBeenCalledOnce();

    // Unrelated messages are ignored; the explicit fallback calls skipWaiting again.
    (handlers.message as unknown as (e: { data?: unknown }) => void)?.({ data: { type: 'OTHER' } });
    expect(skipWaiting).toHaveBeenCalledOnce();
    (handlers.message as unknown as (e: { data?: unknown }) => void)?.({
      data: { type: 'SUN_ACTIVATE_UPDATE' },
    });
    expect(skipWaiting).toHaveBeenCalledTimes(2);

    handlers.activate!({
      waitUntil: (promise: Promise<unknown>) => {
        pending = promise;
      },
    });
    await pending;
    expect(deleted).toEqual(['sun-shell-retired']);
    expect(deleted).not.toContain('sun-shell-v1');
    expect(deleted).not.toContain('unrelated-data');
    expect(cache.put).toHaveBeenCalledWith('/index.html', expect.any(Response));
    expect(claim).toHaveBeenCalledOnce();

    let response: Promise<unknown> | undefined;
    handlers.fetch!({
      request: { method: 'GET', mode: 'navigate', url: 'https://sun.test/?code=example' },
      respondWith: (promise: Promise<unknown>) => {
        response = promise;
      },
    });
    expect(await ((await response) as Response).text()).toBe('/index.html');
    handlers.fetch!({
      request: {
        method: 'GET',
        mode: 'cors',
        url: 'https://sun.test/assets/' + assets.find((x) => x.endsWith('.js')),
      },
      respondWith: (promise: Promise<unknown>) => {
        response = promise;
      },
    });
    expect(await ((await response) as Response).text()).toMatch(/^\/assets\//);
    expect(network).not.toHaveBeenCalled();

    response = undefined;
    handlers.fetch!({
      request: { method: 'GET', mode: 'navigate', url: 'https://sun.test/privacidad' },
      respondWith: (promise: Promise<unknown>) => {
        response = promise;
      },
    });
    expect(response).toBeUndefined();

    response = undefined;
    handlers.fetch!({
      request: { method: 'GET', mode: 'cors', url: 'https://sun.test/api/private' },
      respondWith: (promise: Promise<unknown>) => {
        response = promise;
      },
    });
    expect(response).toBeUndefined();
  });

  it('serves two previous asset generations read-only and rejects SPA HTML for asset requests', async () => {
    const worker = (await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'))
      .replace('__SUN_CACHE_VERSION__', 'current')
      .replace('/*__SUN_SHELL__*/ []', JSON.stringify(['/index.html', '/assets/app-new.js']));
    type WorkerEvent = {
      waitUntil?: (promise: Promise<unknown>) => void;
      respondWith?: (promise: Promise<unknown>) => void;
      request?: { method: string; mode: string; url: string };
    };
    const handlers: Record<string, (event: WorkerEvent) => void> = {};
    const data = new Map<string, Map<string, Response>>([
      ['sun-shell-retired', new Map()],
      ['sun-shell-older', new Map([['/assets/lazy-two-back.js', new Response('older chunk')]])],
      [
        'sun-shell-previous',
        new Map([
          [
            '/index.html',
            new Response('<html>legacy</html>', { headers: { 'Content-Type': 'text/html' } }),
          ],
          [
            '/assets/lazy-old.js',
            new Response('export const generation = "old"', {
              headers: { 'Content-Type': 'text/javascript' },
            }),
          ],
        ]),
      ],
      [
        'sun-shell-current',
        new Map([
          [
            '/index.html',
            new Response('<html>current</html>', { headers: { 'Content-Type': 'text/html' } }),
          ],
        ]),
      ],
      ['sun-shell-next-installing', new Map()],
    ]);
    const deleted: string[] = [];
    const caches = {
      open: vi.fn(async (key: string) => ({
        addAll: vi.fn(async (files: string[]) => {
          const entries = data.get(key)!;
          for (const file of files) {
            entries.set(file, new Response(file, { headers: { 'Content-Type': 'text/plain' } }));
          }
        }),
        match: vi.fn(async (path: string) => data.get(key)?.get(path)),
        put: vi.fn(
          async (path: string, response: Response) => void data.get(key)?.set(path, response),
        ),
      })),
      match: vi.fn(async (path: string, { cacheName }: { cacheName: string }) =>
        data.get(cacheName)?.get(path),
      ),
      keys: vi.fn(async () => [...data.keys()]),
      delete: vi.fn(async (key: string) => {
        deleted.push(key);
        return data.delete(key);
      }),
    };
    const network = vi.fn(
      async () =>
        new Response('<!doctype html><title>SPA rewrite</title>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    );
    const self = {
      location: { origin: 'https://sun.test' },
      addEventListener: (name: string, fn: (event: WorkerEvent) => void) => {
        handlers[name] = fn;
      },
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn() },
    };
    runInNewContext(worker, { self, caches, URL, fetch: network });

    let pending: Promise<unknown> = Promise.resolve();
    handlers.activate!({ waitUntil: (promise) => void (pending = promise) });
    await pending;
    expect(deleted).toEqual(['sun-shell-retired']);
    expect(data.has('sun-shell-previous')).toBe(true);
    expect(data.has('sun-shell-next-installing')).toBe(true);
    expect(await data.get('sun-shell-previous')?.get('/index.html')?.text()).toBe(
      '<html>current</html>',
    );
    expect(data.get('sun-shell-previous')?.has('/assets/lazy-old.js')).toBe(true);

    const requestAsset = (url: string) => {
      let response: Promise<unknown> | undefined;
      handlers.fetch!({
        request: { method: 'GET', mode: 'cors', url },
        respondWith: (promise) => void (response = promise),
      });
      return response!;
    };

    const oldChunk = (await requestAsset(
      'https://sun.test/assets/lazy-old.js?v=legacy',
    )) as Response;
    expect(await oldChunk.text()).toBe('export const generation = "old"');
    expect(network).not.toHaveBeenCalled();

    const twoBack = (await requestAsset('https://sun.test/assets/lazy-two-back.js')) as Response;
    expect(await twoBack.text()).toBe('older chunk');
    expect(data.get('sun-shell-current')?.has('/assets/lazy-two-back.js')).toBe(false);
    expect(network).not.toHaveBeenCalled();

    await expect(requestAsset('https://sun.test/assets/deleted-old.js')).rejects.toThrow(
      'HTML returned for asset',
    );
    expect(network).toHaveBeenCalledOnce();
    expect(data.get('sun-shell-current')?.has('/assets/deleted-old.js')).toBe(false);
    expect(data.get('sun-shell-previous')?.has('/assets/deleted-old.js')).toBe(false);
  });

  it('activates every fully precached update, including the version after a legacy migration', async () => {
    type InstallHandler = (e: { waitUntil: (p: Promise<unknown>) => void }) => void;

    const runInstall = async (version: string) => {
      const worker = (await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'))
        .replace('__SUN_CACHE_VERSION__', version)
        .replace('/*__SUN_SHELL__*/ []', JSON.stringify(['/index.html']));
      const handlers: Record<string, InstallHandler> = {};
      let pending: Promise<unknown> = Promise.resolve();
      const skipWaiting = vi.fn();
      const self = {
        location: { origin: 'https://sun.test' },
        addEventListener: (name: string, fn: InstallHandler) => {
          handlers[name] = fn;
        },
        skipWaiting,
        clients: { claim: vi.fn() },
      };
      const caches = {
        open: vi.fn(async () => ({ addAll: vi.fn(async () => {}) })),
      };
      runInNewContext(worker, { self, caches, URL, fetch: vi.fn() });
      handlers.install!({
        waitUntil: (promise: Promise<unknown>) => {
          pending = promise;
        },
      });
      await pending;
      return skipWaiting;
    };

    // Chromium keeps the registration's skip-waiting behavior after a legacy migration.
    // Making every install explicit keeps v2 -> v3 behavior consistent and testable.
    expect(await runInstall('v2')).toHaveBeenCalledOnce();
    expect(await runInstall('v3')).toHaveBeenCalledOnce();
  });
});
