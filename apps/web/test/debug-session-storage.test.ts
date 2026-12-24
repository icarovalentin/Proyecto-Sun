// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { createBrowserSupabaseClient } from '../src/data/auth';

type DebugStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

function openClient() {
  createBrowserSupabaseClient('https://example.invalid', 'fictional-key');
  return createClient.mock.lastCall![2].auth as {
    storageKey: string;
    storage: DebugStorage;
  };
}

describe('debug session storage', () => {
  afterEach(() => {
    localStorage.clear();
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
      expect(localStorage.getItem(storageKey)).toBeNull();
      localStorage.setItem(storageKey, value);
      expect(await storage.getItem(storageKey)).toBeNull();
      localStorage.clear();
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
    expect(localStorage.getItem(storageKey)).toBe(allowed);
    const reopened = openClient();
    expect(await reopened.storage.getItem(reopened.storageKey)).toBe(allowed);

    localStorage.clear();
    for (const rejected of [
      { user },
      { access_token: '', user },
      { access_token: 'fictional-token', user: { ...user, email: 'c@example.invalid' } },
      { access_token: 'fictional-token', user: { ...user, id: 'fictional-a' } },
    ].map((value) => JSON.stringify(value))) {
      await storage.setItem(storageKey, rejected);
      expect(localStorage.getItem(storageKey)).toBeNull();
      localStorage.setItem(storageKey, rejected);
      expect(await storage.getItem(storageKey)).toBeNull();
      localStorage.clear();
    }
  });

  it('keeps the previous allowed session when a rejected or failed write arrives', async () => {
    vi.stubEnv('MODE', 'sun-debug');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_USER_IDS', 'fictional-a');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_EMAILS', 'a@example.invalid');
    const { storage, storageKey } = openClient();
    const allowed = JSON.stringify({ user: { id: 'fictional-a', email: 'a@example.invalid' } });
    await storage.setItem(storageKey, allowed);
    expect(localStorage.getItem(storageKey)).toBe(allowed);

    const rejected = [
      { user: { id: 'fictional-b', email: 'b@example.invalid' } },
      { user: { id: 'fictional-a', email: 'b@example.invalid' } },
      { user: { id: 'fictional-b', email: 'a@example.invalid' } },
      { user: { id: 'fictional-a' } },
    ];
    for (const payload of rejected) {
      await storage.setItem(storageKey, JSON.stringify(payload));
      expect(localStorage.getItem(storageKey)).toBe(allowed);
    }
    await storage.setItem(storageKey, '{');
    expect(localStorage.getItem(storageKey)).toBe(allowed);

    const realStorage = window.localStorage;
    const failing = {
      getItem: (key: string) => realStorage.getItem(key),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: (key: string) => realStorage.removeItem(key),
      clear: () => realStorage.clear(),
      key: (index: number) => realStorage.key(index),
      get length() {
        return realStorage.length;
      },
    };
    const setItem = vi.spyOn(window, 'localStorage', 'get').mockReturnValue(failing);
    try {
      const rotated = JSON.stringify({
        user: { id: 'fictional-a', email: 'a@example.invalid' },
        access_token: 'rotated-fictional-token',
      });
      await storage.setItem(storageKey, rotated);
      expect(realStorage.getItem(storageKey)).toBe(allowed);
      expect(await storage.getItem(storageKey)).toBe(allowed);
    } finally {
      setItem.mockRestore();
    }
  });

  it('does not configure debug storage for a production build', async () => {
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('DEV', false);
    createBrowserSupabaseClient('https://example.invalid', 'fictional-key');
    const { storage, storageKey } = createClient.mock.lastCall![2].auth;
    // Production keeps the SDK's default key and window.localStorage; the wrapper only adds the
    // signed-out mark, so a session saved before this change still opens.
    expect(storageKey).toBeUndefined();
    window.localStorage.setItem('sb-example-auth-token', 'kept');
    expect(await storage.getItem('sb-example-auth-token')).toBe('kept');
    window.localStorage.removeItem('sb-example-auth-token');
  });

  it('blocks the session when the debug build has no valid test account configured', async () => {
    vi.stubEnv('MODE', 'sun-debug');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_USER_IDS', '');
    vi.stubEnv('VITE_SUN_DEBUG_ALLOWED_EMAILS', '');
    const { storage, storageKey } = openClient();
    const value = JSON.stringify({ user: { id: 'fictional-a', email: 'a@example.invalid' } });
    await storage.setItem(storageKey, value);
    expect(localStorage.getItem(storageKey)).toBeNull();
    localStorage.setItem(storageKey, value);
    expect(await storage.getItem(storageKey)).toBeNull();
  });
});
