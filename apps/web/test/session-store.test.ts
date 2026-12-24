import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@sun/data';
import { createAuthController, SESSION_NOT_SAVED, SIGN_OUT_NOT_SAVED } from '../src/data/auth';
import {
  closeSessionStoreForTests,
  durableSessionStorage,
  failSessionStoreForTests,
  whileSigningOut,
} from '../src/data/sessionStore';

// Questão, 24/12: with the session in localStorage, which Chrome writes to disk late, closing
// Chrome right after signing out brought the old account back, and closing it right after another
// account signed in could lose the new one. The session now lives in IndexedDB, and every write is
// committed before the SDK reports it done. "Reopening" closes the database and opens it again; a
// localStorage value that "reappears" stands for Chrome writing an old value to disk late.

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

/** As if the app were closed and opened again: only what is committed in IndexedDB remains. */
async function reopen() {
  await closeSessionStoreForTests();
}

afterEach(async () => {
  await closeSessionStoreForTests();
  vi.unstubAllGlobals();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase('sun-auth');
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
});

describe('sessão guardada no IndexedDB', () => {
  it('quem já estava conectado continua: a sessão é copiada do localStorage uma única vez', async () => {
    const { data, area } = memoryArea();
    data.set(KEY, SESSION);
    const storage = durableSessionStorage(() => area);
    expect(await storage.getItem(KEY)).toBe(SESSION);
    expect(data.has(KEY)).toBe(false);
    await reopen();
    expect(await storage.getItem(KEY)).toBe(SESSION);
  });

  it('depois da cópia o localStorage não é mais lido, mesmo que a chave antiga reapareça', async () => {
    const { data, area } = memoryArea();
    data.set(KEY, SESSION);
    const storage = durableSessionStorage(() => area);
    await storage.getItem(KEY);
    await storage.removeItem(KEY);
    data.set(KEY, SESSION);
    await reopen();
    expect(await storage.getItem(KEY)).toBeNull();
  });

  it('uma sessão nova gravada antes de qualquer leitura nunca é trocada pela antiga do localStorage', async () => {
    const { data, area } = memoryArea();
    data.set(KEY, SESSION);
    const storage = durableSessionStorage(() => area);
    const fresh = JSON.stringify({ access_token: 'new', user: { id: 'u-2' } });
    await storage.setItem(KEY, fresh);
    await reopen();
    expect(await storage.getItem(KEY)).toBe(fresh);
  });

  it('duas abas lendo ao mesmo tempo veem a mesma sessão', async () => {
    const { data, area } = memoryArea();
    data.set(KEY, SESSION);
    const tabA = durableSessionStorage(() => area);
    const tabB = durableSessionStorage(() => area);
    const [a, b] = await Promise.all([tabA.getItem(KEY), tabB.getItem(KEY)]);
    expect(a).toBe(SESSION);
    expect(b).toBe(SESSION);
  });

  it('sem IndexedDB, nenhuma sessão é lida (nem a antiga do localStorage) e entrar dá erro', async () => {
    await closeSessionStoreForTests();
    vi.stubGlobal('indexedDB', undefined);
    const { data, area } = memoryArea();
    data.set(KEY, SESSION);
    const storage = durableSessionStorage(() => area);
    expect(await storage.getItem(KEY)).toBeNull();
    const fresh = JSON.stringify({ access_token: 'new', user: { id: 'u-2' } });
    await expect(storage.setItem(KEY, fresh)).rejects.toThrow();
    expect(await storage.getItem(KEY)).toBeNull();
    await closeSessionStoreForTests();
  });

  it('uma renovação atrasada de outra aba não grava por cima de uma saída nem de outra conta', async () => {
    const { area } = memoryArea();
    const tab1 = durableSessionStorage(() => area);
    const tab2 = durableSessionStorage(() => area);
    await tab1.setItem(KEY, SESSION);
    expect(await tab2.getItem(KEY)).toBe(SESSION);
    await tab1.removeItem(KEY);
    await tab2.setItem(KEY, JSON.stringify({ access_token: 'late', user: { id: 'u-1' } }));
    expect(await tab1.getItem(KEY)).toBeNull();
    const other = JSON.stringify({ access_token: 'b', user: { id: 'u-b' } });
    await tab1.setItem(KEY, other);
    await tab2.setItem(KEY, JSON.stringify({ access_token: 'late-2', user: { id: 'u-1' } }));
    await reopen();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBe(other);
  });

  it('durante a saída o SDK não vê a sessão, e nenhuma renovação a grava de novo', async () => {
    const { area } = memoryArea();
    const storage = durableSessionStorage(() => area);
    await storage.setItem(KEY, SESSION);
    await whileSigningOut(async () => {
      expect(await storage.getItem(KEY)).toBeNull();
      await storage.setItem(KEY, JSON.stringify({ access_token: 'late', user: { id: 'u-1' } }));
    });
    expect(await storage.getItem(KEY)).toBe(SESSION);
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
  it('o servidor recebe o pedido com o token, e a sessão sai do aparelho sem esperar a resposta', async () => {
    const { auth, client } = fakeClient({}, { signOut: vi.fn(() => new Promise(() => {})) });
    const ctrl = createAuthController(client as unknown as SupabaseClient, {
      native: false,
      serverSignOutWaitMs: 50,
    });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(auth.admin.signOut).toHaveBeenCalledWith('tok', 'global');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('sem internet a saída vale neste aparelho e nada é enviado', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const { auth, client } = fakeClient();
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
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
  });

  it('sem resposta do servidor, a sessão fica como está', async () => {
    const getUser = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
    const { auth, client } = fakeClient({ getUser });
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    await ctrl.getUser();
    await flush();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('apagar a conta também encerra no servidor e sai do aparelho', async () => {
    const { auth, client } = fakeClient();
    const ctrl = createAuthController(client as unknown as SupabaseClient, { native: false });
    expect(await ctrl.deleteAccount()).toEqual({ ok: true });
    expect(auth.admin.signOut).toHaveBeenCalledWith('tok', 'global');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
});

// With the real Supabase client; only the network is replaced. The session starts in localStorage,
// as for someone signed in before this update.
describe('saída e entrada com o cliente real do Supabase', () => {
  const URL_BASE = 'https://example.supabase.co';
  const STORAGE_KEY = 'sb-example-auth-token';

  function legacySession() {
    const now = Math.floor(Date.now() / 1000);
    return JSON.stringify({
      access_token: 'fictional-access',
      refresh_token: 'fictional-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      user: { id: 'u-real', aud: 'authenticated', email: 'a@example.invalid' },
    });
  }

  function realSetup(answer: (url: string, init?: RequestInit) => Promise<Response>) {
    const { data, area } = memoryArea();
    data.set(STORAGE_KEY, legacySession());
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push(url);
      return answer(url, init);
    });
    const make = () =>
      createClient(URL_BASE, 'fictional-anon-key', {
        auth: {
          persistSession: true,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storage: durableSessionStorage(() => area),
        },
        global: { fetch: fetchMock as unknown as typeof fetch },
      }) as unknown as SupabaseClient;
    const logouts = () => calls.filter((u) => u.includes('/auth/v1/logout'));
    const signIns = () => calls.filter((u) => u.includes('/auth/v1/token'));
    /** Closes the app (Chrome closed by force) and opens it again with a new client. */
    const reopenApp = async () => {
      await reopen();
      // Chrome writes the old localStorage value to disk late: it shows up again.
      data.set(STORAGE_KEY, legacySession());
      return make();
    };
    return { data, area, client: make(), logouts, signIns, reopenApp };
  }

  const userOf = async (client: SupabaseClient) =>
    (await client.auth.getSession()).data.session?.user.id ?? null;

  it('com resposta do servidor: um pedido de saída, e A não volta ao reabrir', async () => {
    const { client, logouts, reopenApp } = realSetup(
      async () => new Response(null, { status: 204 }),
    );
    const ctrl = createAuthController(client, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(logouts()).toHaveLength(1);
    expect(logouts()[0]).toContain('scope=global');
    expect(await userOf(await reopenApp())).toBeNull();
  });

  it('sem resposta do servidor: o pedido sai uma vez e A não volta ao reabrir', async () => {
    const { client, logouts, reopenApp } = realSetup(() => new Promise<Response>(() => {}));
    const ctrl = createAuthController(client, { native: false, serverSignOutWaitMs: 50 });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(logouts()).toHaveLength(1);
    expect(await userOf(await reopenApp())).toBeNull();
  });

  it('com erro do servidor: um pedido só, e A não volta ao reabrir', async () => {
    const { client, logouts, reopenApp } = realSetup(
      async () => new Response(JSON.stringify({ msg: 'boom' }), { status: 500 }),
    );
    const ctrl = createAuthController(client, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(logouts()).toHaveLength(1);
    expect(await userOf(await reopenApp())).toBeNull();
  });

  it('sem internet: nada é enviado, e A não volta ao reabrir, nem com rede', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const { client, logouts, reopenApp } = realSetup(
      async () => new Response(null, { status: 204 }),
    );
    const ctrl = createAuthController(client, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(logouts()).toHaveLength(0);
    vi.stubGlobal('navigator', { onLine: true });
    expect(await userOf(await reopenApp())).toBeNull();
  });

  /**
   * A small Auth server: it keeps the live sessions, answers sign-in with a new one, and holds its
   * answer to the global sign-out until the test lets it go; only then does it end every session of
   * that account.
   */
  function slowLogoutServer() {
    const live = new Map<string, string>([['fictional-access', 'u-real']]);
    const ids: Record<string, string> = {
      'a@example.invalid': 'u-real',
      'b@example.invalid': 'u-b',
    };
    let n = 0;
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    const answer = async (url: string, init?: RequestInit) => {
      if (url.includes('/auth/v1/logout')) {
        const bearer =
          new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? '';
        const user = live.get(bearer);
        await released;
        for (const [token, owner] of [...live]) if (owner === user) live.delete(token);
        return new Response(null, { status: 204 });
      }
      if (url.includes('/auth/v1/token')) {
        const { email } = JSON.parse(String(init?.body)) as { email: string };
        const id = ids[email] ?? 'u-unknown';
        const token = `fictional-new-${++n}`;
        live.set(token, id);
        const now = Math.floor(Date.now() / 1000);
        return new Response(
          JSON.stringify({
            access_token: token,
            refresh_token: `${token}-refresh`,
            token_type: 'bearer',
            expires_in: 3600,
            expires_at: now + 3600,
            user: {
              id,
              aud: 'authenticated',
              email,
              email_confirmed_at: '2026-12-01T00:00:00Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    return { live, release, answer };
  }

  it('A sai e B entra antes da resposta; Chrome fechado logo depois: B continua e A não volta', async () => {
    const server = slowLogoutServer();
    const { client, logouts, reopenApp } = realSetup(server.answer);
    const ctrl = createAuthController(client, {
      native: false,
      serverSignOutWaitMs: 20,
      signInWaitMs: 0,
    });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(await ctrl.signInWithEmail('b@example.invalid', 'fictional')).toEqual({ ok: true });
    // Chrome is closed by force as soon as the sign-in shows as done.
    const reopened = await reopenApp();
    expect(await userOf(reopened)).toBe('u-b');
    server.release();
    await flush();
    expect(logouts()).toHaveLength(1);
    expect(server.live.has('fictional-access')).toBe(false);
    const token = (await reopened.auth.getSession()).data.session!.access_token;
    expect(server.live.get(token)).toBe('u-b');
    expect(await userOf(await reopenApp())).toBe('u-b');
  });

  it('A sai e entra de novo antes da resposta: a entrada espera, e a saída atrasada não derruba a sessão nova', async () => {
    const server = slowLogoutServer();
    const { client, logouts, signIns, reopenApp } = realSetup(server.answer);
    const ctrl = createAuthController(client, { native: false, serverSignOutWaitMs: 20 });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    const signingIn = ctrl.signInWithEmail('a@example.invalid', 'fictional');
    await flush();
    // Still waiting for the server's answer to the sign-out: nothing sent yet.
    expect(signIns()).toHaveLength(0);
    server.release();
    expect(await signingIn).toEqual({ ok: true });
    await flush();
    expect(logouts()).toHaveLength(1);
    const reopened = await reopenApp();
    const session = (await reopened.auth.getSession()).data.session;
    expect(session?.user.id).toBe('u-real');
    expect(session?.access_token).not.toBe('fictional-access');
    expect(server.live.get(session!.access_token)).toBe('u-real');
  });

  // Robin, 24/12 (91 of 96): the four cases below brought A back or lost B.

  it('sem internet, se a exclusão falha: a saída é avisada, a sessão some nesta abertura e A não volta', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const { data, client, logouts, reopenApp } = realSetup(
      async () => new Response(null, { status: 204 }),
    );
    expect(await userOf(client)).toBe('u-real');
    const ctrl = createAuthController(client, { native: false });
    failSessionStoreForTests((mode) => mode === 'readwrite');
    expect(await ctrl.signOut()).toEqual({ ok: false, message: SIGN_OUT_NOT_SAVED });
    expect(logouts()).toHaveLength(0);
    expect(await userOf(client)).toBeNull();
    // Opening again (the failure is gone): the removal is retried, and A stays out.
    expect(await userOf(await reopenApp())).toBeNull();
    expect(data.has('sun:session-removal-pending')).toBe(false);
    expect(await userOf(await reopenApp())).toBeNull();
  });

  it('com o IndexedDB indisponível por um tempo, B não entra (aviso de erro) e A não volta depois', async () => {
    const server = slowLogoutServer();
    server.release();
    const { client, reopenApp } = realSetup(server.answer);
    expect(await userOf(client)).toBe('u-real');
    const ctrl = createAuthController(client, { native: false });
    failSessionStoreForTests(() => true);
    expect(await ctrl.signOut()).toEqual({ ok: false, message: SIGN_OUT_NOT_SAVED });
    expect(await ctrl.signInWithEmail('b@example.invalid', 'fictional')).toEqual({
      ok: false,
      message: SESSION_NOT_SAVED,
    });
    expect(await userOf(client)).toBeNull();
    const reopened = await reopenApp();
    expect(await userOf(reopened)).toBeNull();
    expect(await userOf(await reopenApp())).toBeNull();
  });

  it('uma renovação atrasada de outra aba não traz A de volta depois da saída', async () => {
    const { area, client, reopenApp } = realSetup(async () => new Response(null, { status: 204 }));
    const otherTab = durableSessionStorage(() => area);
    const seenByOtherTab = await otherTab.getItem(STORAGE_KEY);
    expect(seenByOtherTab).not.toBeNull();
    const ctrl = createAuthController(client, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    const refreshed = JSON.parse(seenByOtherTab!) as Record<string, unknown>;
    await otherTab.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...refreshed, access_token: 'fictional-refreshed' }),
    );
    expect(await userOf(client)).toBeNull();
    expect(await userOf(await reopenApp())).toBeNull();
  });

  it('se a gravação de B falha, o login não aparece como feito e nada volta ao reabrir', async () => {
    const server = slowLogoutServer();
    server.release();
    const { client, reopenApp } = realSetup(server.answer);
    const ctrl = createAuthController(client, { native: false });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    failSessionStoreForTests((mode) => mode === 'readwrite');
    expect(await ctrl.signInWithEmail('b@example.invalid', 'fictional')).toEqual({
      ok: false,
      message: SESSION_NOT_SAVED,
    });
    expect(await userOf(client)).toBeNull();
    failSessionStoreForTests(null);
    expect(await userOf(await reopenApp())).toBeNull();
  });
});
