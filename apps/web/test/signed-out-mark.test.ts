import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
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

function fakeClient(overrides: Record<string, unknown> = {}, admin = {}) {
  const session = { access_token: 'tok', user: { id: 'u-1', email: 'a@example.invalid' } };
  const auth = {
    getSession: vi.fn().mockResolvedValue({ data: { session } }),
    onAuthStateChange: vi
      .fn()
      .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    getUser: vi.fn().mockResolvedValue({ data: { user: session.user }, error: null }),
    admin: { signOut: vi.fn().mockResolvedValue({ data: null, error: null }), ...admin },
    ...overrides,
  };
  return { auth, client: { auth, rpc: vi.fn().mockResolvedValue({ error: null }) } };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('Cerrar sesión e abrir o app', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a marca está gravada antes de pedir a saída ao servidor; fechar no meio não traz a sessão', async () => {
    const { area } = memoryArea();
    const storage = markAwareStorage(() => area);
    await storage.setItem(KEY, SESSION);
    // The server never answers: Chrome is closed while the request is on its way.
    const { auth, client } = fakeClient({}, { signOut: vi.fn(() => new Promise(() => {})) });
    const ctrl = createAuthController(client as unknown as SupabaseClient, {
      native: false,
      serverSignOutWaitMs: 50,
    });
    const done = ctrl.signOut();
    await flush();
    expect(auth.admin.signOut).toHaveBeenCalledWith('tok', 'global');
    reopen();
    expect(await storage.getItem(KEY)).toBeNull();
    expect(await done).toEqual({ ok: true });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('sem internet a saída vale neste aparelho e nada é enviado', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const { auth, client } = fakeClient();
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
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
    expect(auth.admin.signOut).toHaveBeenCalledWith('tok', 'global');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    reopen();
    expect(await isSignedOut()).toBe(true);
  });
});

// Robin, 24/12: with the mark written first, the real SDK no longer saw the session and sent no
// logout at all, so the session stayed valid on the server until it ran out. These tests use the
// real Supabase client; only the network is replaced.
describe('saída com o cliente real do Supabase', () => {
  const URL_BASE = 'https://example.supabase.co';
  const STORAGE_KEY = 'sb-example-auth-token';

  function realSetup(answer: (url: string) => Promise<Response>) {
    const { data, area } = memoryArea();
    const now = Math.floor(Date.now() / 1000);
    data.set(
      STORAGE_KEY,
      JSON.stringify({
        access_token: 'fictional-access',
        refresh_token: 'fictional-refresh',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: now + 3600,
        user: { id: 'u-real', aud: 'authenticated', email: 'a@example.invalid' },
      }),
    );
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push(url);
      return answer(url);
    });
    const client = createClient(URL_BASE, 'fictional-anon-key', {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storage: markAwareStorage(() => area),
      },
      global: { fetch: fetchMock as unknown as typeof fetch },
    });
    const logouts = () => calls.filter((u) => u.includes('/auth/v1/logout'));
    return { data, client: client as unknown as SupabaseClient, logouts };
  }

  it('com resposta do servidor: um pedido de saída, e a sessão sai do aparelho', async () => {
    const { data, client, logouts } = realSetup(async () => new Response(null, { status: 204 }));
    const ctrl = createAuthController(client, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(logouts()).toHaveLength(1);
    expect(logouts()[0]).toContain('scope=global');
    expect(data.has(STORAGE_KEY)).toBe(false);
    reopen();
    expect(await isSignedOut()).toBe(true);
  });

  it('sem resposta do servidor: o pedido sai uma vez e a sessão sai do aparelho mesmo assim', async () => {
    const { data, client, logouts } = realSetup(() => new Promise<Response>(() => {}));
    const ctrl = createAuthController(client, { native: false, serverSignOutWaitMs: 50 });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(logouts()).toHaveLength(1);
    expect(data.has(STORAGE_KEY)).toBe(false);
  });

  it('com erro do servidor: um pedido só, e a sessão sai do aparelho', async () => {
    const { data, client, logouts } = realSetup(
      async () => new Response(JSON.stringify({ msg: 'boom' }), { status: 500 }),
    );
    const ctrl = createAuthController(client, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(logouts()).toHaveLength(1);
    expect(data.has(STORAGE_KEY)).toBe(false);
  });
});
