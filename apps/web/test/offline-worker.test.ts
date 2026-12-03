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
    const stored = new Map<string, string>();
    const deleted: string[] = [];
    let pending: Promise<unknown> = Promise.resolve();
    const cache = {
      addAll: vi.fn(async (files: string[]) => {
        for (const file of files) {
          stored.set(file, file);
        }
      }),
      match: vi.fn(async (key: string) => stored.get(key)),
    };
    const network = vi.fn(async () => {
      throw new Error('offline');
    });
    const claim = vi.fn();
    const self = {
      location: { origin: 'https://sun.test' },
      addEventListener: (name: string, fn: (event: WorkerEvent) => void) => {
        handlers[name] = fn;
      },
      clients: { claim },
    };
    const caches = {
      open: vi.fn(async () => cache),
      keys: async () => ['unrelated-data', 'sun-shell-v1', 'sun-shell-current'],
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
    expect(worker).not.toContain('skipWaiting');
    handlers.activate!({
      waitUntil: (promise: Promise<unknown>) => {
        pending = promise;
      },
    });
    await pending;
    expect(deleted).toContain('sun-shell-v1');
    expect(deleted).not.toContain('unrelated-data');
    expect(claim).toHaveBeenCalledOnce();

    let response: Promise<unknown> | undefined;
    handlers.fetch!({
      request: { method: 'GET', mode: 'navigate', url: 'https://sun.test/?code=example' },
      respondWith: (promise: Promise<unknown>) => {
        response = promise;
      },
    });
    expect(await response).toBe('/index.html');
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
    expect(await response).toMatch(/^\/assets\//);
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
});
