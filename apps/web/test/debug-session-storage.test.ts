// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { createBrowserSupabaseClient } from '../src/data/auth';
import { closeSessionStoreForTests, failSessionStoreForTests } from '../src/data/sessionStore';

// Debug builds keep the session in the same IndexedDB storage as production (sessionStore.ts) and
// only accept their test accounts: a refused session is neither saved nor brought back.

/** A fresh device: no saved session, nothing copied from localStorage yet. */
async function freshDevice() {
  await closeSessionStoreForTests();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase('sun-auth');
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
  localStorage.clear();
}

type DebugStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

function openClient() {
  createBrowserSupabaseClient('https://example.invalid', 'fictional-key');
  const auth = createClient.mock.lastCall![2].auth as {
    storageKey: string;
    storage: DebugStorage & { signingIn<T>(work: () => Promise<T>): Promise<T> };
  };
  const { storage } = auth;
  // Every write here stands for a sign-in, which the app always marks explicitly.
  return {
    storageKey: auth.storageKey,
    storage: {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => storage.signingIn(() => storage.setItem(key, value)),
      removeItem: (key: string) => storage.removeItem(key),
    } satisfies DebugStorage,
  };
}

describe('debug session storage', () => {
  afterEach(async () => {
    await freshDevice();
    vi.unstubAllEnvs();
    createClient.mockClear();
  });

  it('restores only the allowed fictional session after reopening', async () => {
    vi.stubEnv('MODE', 'sun-debug');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_USER_IDS', 'fictional-a');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_EMAILS', 'a@example.invalid');
    const first = openClient();
    const value = JSON.stringify({ user: { id: 'fictional-a', email: 'a@example.invalid' } });
    expect(first.storageKey).toBe('sun-debug-auth');
    await first.storage.setItem(first.storageKey, value);
    expect(localStorage.getItem(first.storageKey)).toBeNull();
    await closeSessionStoreForTests();
    const reopened = openClient();
    expect(await reopened.storage.getItem(reopened.storageKey)).toBe(value);
    await reopened.storage.removeItem(reopened.storageKey);
    expect(await first.storage.getItem(first.storageKey)).toBeNull();
  });

  it('does not write or restore unauthorized and malformed sessions', async () => {
    vi.stubEnv('MODE', 'sun-debug');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_USER_IDS', 'fictional-a');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_EMAILS', 'a@example.invalid');
    const { storage, storageKey } = openClient();
    const rejected = [
      { id: 'fictional-b', email: 'b@example.invalid' },
      { id: 'fictional-a', email: 'b@example.invalid' },
      { id: 'fictional-b', email: 'a@example.invalid' },
      { id: 'fictional-a' },
    ].map((user) => JSON.stringify({ user }));
    for (const value of [...rejected, '{']) {
      await storage.setItem(storageKey, value);
      expect(await storage.getItem(storageKey)).toBeNull();
      expect(localStorage.getItem(storageKey)).toBeNull();
      // A refused session left in localStorage by an older version is not brought back either.
      await freshDevice();
      localStorage.setItem(storageKey, value);
      expect(await openClient().storage.getItem(storageKey)).toBeNull();
      await freshDevice();
    }
  });

  it('keeps an additional test account token for the server check and rejects claims without one', async () => {
    vi.stubEnv('MODE', 'sun-debug');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_USER_IDS', 'fictional-a');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_EMAILS', 'a@example.invalid');
    vi.stubEnv('VITE_SUN_DEBUG_EXTRA_EMAILS', 'b@example.invalid');
    const { storage, storageKey } = openClient();
    const user = { id: 'created-in-app', email: 'b@example.invalid' };
    const allowed = JSON.stringify({ access_token: 'fictional-token', user });
    await storage.setItem(storageKey, allowed);
    await closeSessionStoreForTests();
    const reopened = openClient();
    expect(await reopened.storage.getItem(reopened.storageKey)).toBe(allowed);
    await freshDevice();
    for (const rejected of [
      { user },
      { access_token: '', user },
      { access_token: 'fictional-token', user: { ...user, email: 'c@example.invalid' } },
      { access_token: 'fictional-token', user: { ...user, id: 'fictional-a' } },
    ].map((value) => JSON.stringify(value))) {
      const fresh = openClient().storage;
      await fresh.setItem(storageKey, rejected);
      expect(await fresh.getItem(storageKey)).toBeNull();
      await freshDevice();
      localStorage.setItem(storageKey, rejected);
      expect(await openClient().storage.getItem(storageKey)).toBeNull();
      await freshDevice();
    }
  });

  it('keeps the previous allowed session when a rejected or failed write arrives', async () => {
    vi.stubEnv('MODE', 'sun-debug');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_USER_IDS', 'fictional-a');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_EMAILS', 'a@example.invalid');
    const { storage, storageKey } = openClient();
    const allowed = JSON.stringify({ user: { id: 'fictional-a', email: 'a@example.invalid' } });
    await storage.setItem(storageKey, allowed);
    const rejected = [
      { user: { id: 'fictional-b', email: 'b@example.invalid' } },
      { user: { id: 'fictional-a', email: 'b@example.invalid' } },
      { user: { id: 'fictional-b', email: 'a@example.invalid' } },
      { user: { id: 'fictional-a' } },
    ];
    for (const payload of rejected) {
      await storage.setItem(storageKey, JSON.stringify(payload));
      expect(await storage.getItem(storageKey)).toBe(allowed);
    }
    await storage.setItem(storageKey, '{');
    expect(await storage.getItem(storageKey)).toBe(allowed);
    // A write that cannot be saved is reported, and the previous session stays.
    const rotated = JSON.stringify({
      user: { id: 'fictional-a', email: 'a@example.invalid' },
      access_token: 'rotated-fictional-token',
    });
    failSessionStoreForTests((part, mode) => part === 'session' && mode === 'readwrite');
    await expect(storage.setItem(storageKey, rotated)).rejects.toThrow();
    failSessionStoreForTests(null);
    await closeSessionStoreForTests();
    expect(await openClient().storage.getItem(storageKey)).toBe(allowed);
  });

  it('does not configure debug storage for a production build', () => {
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('DEV', false);
    createBrowserSupabaseClient('https://example.invalid', 'fictional-key');
    // Production keeps the SDK's default key; the session goes to IndexedDB (sessionStore.ts).
    expect(createClient.mock.lastCall![2].auth.storageKey).toBeUndefined();
    expect(typeof createClient.mock.lastCall![2].auth.storage.getItem).toBe('function');
  });

  it('blocks the session when the debug build has no valid test account configured', async () => {
    vi.stubEnv('MODE', 'sun-debug');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_USER_IDS', '');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_EMAILS', '');
    const { storage, storageKey } = openClient();
    const value = JSON.stringify({ user: { id: 'fictional-a', email: 'a@example.invalid' } });
    await storage.setItem(storageKey, value);
    expect(await storage.getItem(storageKey)).toBeNull();
    await freshDevice();
    localStorage.setItem(storageKey, value);
    expect(await openClient().storage.getItem(storageKey)).toBeNull();
  });
});
