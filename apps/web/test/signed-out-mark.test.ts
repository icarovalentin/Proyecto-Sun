import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@sun/data';
import { createAuthController } from '../src/data/auth';
import {
  clearSignedOut,
  forgetSignedOutCache,
  isSignedOut,
  markAwareStorage,
  markSignedOut,
  whileSigningOut,
} from '../src/data/signedOutMark';

// Questão, 24/12: in the app installed from Chrome, closing Chrome right after "Cerrar sesión"
// brought the old session back 2 times out of 3 (Chrome writes localStorage to disk late, and the
// SDK removed the session only after the server answered). The "signed out" mark is in IndexedDB,
// written before anything else, and the session storage obeys it.

const KEY = 'sb-test-auth-token';
const SESSION = JSON.stringify({ access_token: 'tok', user: { id: 'u-1' } });

function memoryArea() {
  const data = new Map<string, string>();
  return {
    data,
    area: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    },
  };
}

/** As if the app were closed and opened again: only what is on disk remains. */
function reopen() {
  forgetSignedOutCache();
}

afterEach(async () => {
  reopen();
  await clearSignedOut();
  reopen();
});

describe('marca de "saiu" que sobrevive a fechar o app', () => {
  it('com a marca, a sessão antiga não volta ao reabrir, nem depois de recarregar', async () => {
    const { data, area } = memoryArea();
    const storage = markAwareStorage(() => area);
    await storage.setItem(KEY, SESSION);
    await markSignedOut('u-1');
    reopen();
    expect(await storage.getItem(KEY)).toBeNull();
    expect(data.has(KEY)).toBe(false);
    expect(await isSignedOut()).toBe(true);
  });

  it('entrar de novo grava a sessão e tira a marca', async () => {
    const { area } = memoryArea();
    const storage = markAwareStorage(() => area);
    await markSignedOut('u-1');
    await storage.setItem(KEY, SESSION);
    reopen();
    expect(await storage.getItem(KEY)).toBe(SESSION);
  });

  it('o código PKCE de uma entrada em curso passa mesmo com a marca', async () => {
    const { area } = memoryArea();
    const storage = markAwareStorage(() => area);
    await markSignedOut('u-1');
    await storage.setItem(`${KEY}-code-verifier`, 'verifier');
    reopen();
    expect(await storage.getItem(`${KEY}-code-verifier`)).toBe('verifier');
    expect(await isSignedOut()).toBe(true);
  });

  it('durante a saída nenhuma sessão é gravada (uma renovação não a traz de volta)', async () => {
    const { data, area } = memoryArea();
    const storage = markAwareStorage(() => area);
    await whileSigningOut(() => storage.setItem(KEY, SESSION));
    expect(data.has(KEY)).toBe(false);
  });
});

function fakeClient(overrides: Record<string, unknown> = {}) {
  const session = { access_token: 'tok', user: { id: 'u-1', email: 'a@example.invalid' } };
  const auth = {
    getSession: vi.fn().mockResolvedValue({ data: { session } }),
    onAuthStateChange: vi
      .fn()
      .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    getUser: vi.fn().mockResolvedValue({ data: { user: session.user }, error: null }),
    ...overrides,
  };
  return { auth, client: { auth, rpc: vi.fn().mockResolvedValue({ error: null }) } };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('Cerrar sesión e abrir o app', () => {
  it('a marca está gravada antes de pedir a saída ao servidor; fechar no meio não traz a sessão', async () => {
    const { area } = memoryArea();
    const storage = markAwareStorage(() => area);
    await storage.setItem(KEY, SESSION);
    // The server never answers: Chrome is closed while the request is on its way.
    const { auth, client } = fakeClient({ signOut: vi.fn(() => new Promise(() => {})) });
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    void ctrl.signOut();
    await flush();
    expect(auth.signOut).toHaveBeenCalledWith();
    reopen();
    expect(await storage.getItem(KEY)).toBeNull();
  });

  it('sem internet a saída vale neste aparelho', async () => {
    const signOut = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: 'Failed to fetch', status: 0 } })
      .mockResolvedValue({ error: null });
    const { client } = fakeClient({ signOut });
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
    reopen();
    expect(await isSignedOut()).toBe(true);
  });

  it('ao abrir com internet, se o servidor diz que a sessão acabou, este aparelho sai', async () => {
    const getUser = vi.fn().mockResolvedValue({
      data: { user: null },
      error: { status: 403, message: 'session_not_found' },
    });
    const { auth, client } = fakeClient({ getUser });
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    await ctrl.getUser();
    await flush();
    expect(getUser).toHaveBeenCalledWith('tok');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    reopen();
    expect(await isSignedOut()).toBe(true);
  });

  it('sem resposta do servidor, a sessão fica como está', async () => {
    const getUser = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
    const { auth, client } = fakeClient({ getUser });
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    await ctrl.getUser();
    await flush();
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(await isSignedOut()).toBe(false);
  });

  it('apagar a conta também deixa a marca antes de sair', async () => {
    const { auth, client } = fakeClient();
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    expect(await ctrl.deleteAccount()).toEqual({ ok: true });
    expect(auth.signOut).toHaveBeenCalled();
    reopen();
    expect(await isSignedOut()).toBe(true);
  });
});
