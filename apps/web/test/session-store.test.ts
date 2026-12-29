import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@sun/data';
import { createAuthController, SESSION_NOT_SAVED, SIGN_OUT_NOT_SAVED } from '../src/data/auth';
import {
  closeSessionStoreForTests,
  durableSessionStorage,
  failSessionStoreForTests,
} from '../src/data/sessionStore';

// Questão, Robin and Batman, 24/12. The session lives in IndexedDB, committed before the SDK
// reports a sign-in or sign-out as done. In these tests "reopening" closes the databases and opens
// them again with a new storage (a new tab or a new run), and the old localStorage value of A is
// written back, standing for Chrome writing it to disk late. Each case below is one pair from
// sign-in, refresh, sign-out, account deletion × a failed write, the database coming back,
// another tab, the app closed in the middle, that could bring A back or lose B without a notice.

const KEY = 'sb-test-auth-token';
const A = JSON.stringify({ access_token: 'a', user: { id: 'u-a' } });
const A_REFRESHED = JSON.stringify({ access_token: 'a-2', user: { id: 'u-a' } });
const B = JSON.stringify({ access_token: 'b', user: { id: 'u-b' } });

function memoryArea({ writable = true } = {}) {
  const data = new Map<string, string>();
  return {
    data,
    area: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (!writable) throw new Error('QuotaExceededError');
        data.set(k, v);
      },
      removeItem: (k: string) => void data.delete(k),
    },
  };
}

const writesFail = (part = 'session') =>
  failSessionStoreForTests((p, mode) => p === part && mode === 'readwrite');
const everythingFails = () => failSessionStoreForTests(() => true);

async function deleteDb(name: string) {
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

afterEach(async () => {
  await closeSessionStoreForTests();
  vi.unstubAllGlobals();
  await deleteDb('sun-auth');
  await deleteDb('sun-auth-pending');
});

describe('armazenamento da sessão', () => {
  it('quem já estava conectado continua: a sessão é copiada do localStorage uma única vez', async () => {
    const { data, area } = memoryArea();
    data.set(KEY, A);
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBe(A);
    expect(data.has(KEY)).toBe(false);
    data.set(KEY, B);
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBe(A);
  });

  it('depois da saída, o valor antigo que reaparece no localStorage não volta', async () => {
    const { data, area } = memoryArea();
    data.set(KEY, A);
    const tab = durableSessionStorage(() => area);
    await tab.getItem(KEY);
    await tab.signingOut(() => tab.removeItem(KEY));
    data.set(KEY, A);
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBeNull();
  });

  it('duas abas lendo ao mesmo tempo veem a mesma sessão', async () => {
    const { data, area } = memoryArea();
    data.set(KEY, A);
    const [a, b] = await Promise.all([
      durableSessionStorage(() => area).getItem(KEY),
      durableSessionStorage(() => area).getItem(KEY),
    ]);
    expect([a, b]).toEqual([A, A]);
  });

  it('sem IndexedDB nenhuma sessão é lida, nem a antiga do localStorage, e entrar falha', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const { data, area } = memoryArea();
    data.set(KEY, A);
    const tab = durableSessionStorage(() => area);
    expect(await tab.getItem(KEY)).toBeNull();
    await expect(tab.signingIn(() => tab.setItem(KEY, B))).rejects.toThrow();
  });

  it('renovar numa aba que nunca leu a sessão não grava (entrada nova só com sinal explícito)', async () => {
    const { area } = memoryArea();
    const tab = durableSessionStorage(() => area);
    await tab.setItem(KEY, A);
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBeNull();
  });

  it('o sinal de entrada de uma aba não deixa a renovação atrasada de outra pular a conferência', async () => {
    const { area } = memoryArea();
    const tab1 = durableSessionStorage(() => area);
    const tab2 = durableSessionStorage(() => area);
    await tab1.signingIn(() => tab1.setItem(KEY, A));
    expect(await tab2.getItem(KEY)).toBe(A);
    await tab1.signingOut(() => tab1.removeItem(KEY));
    let release: () => void = () => {};
    const signingIn = tab1.signingIn(() => new Promise<void>((resolve) => (release = resolve)));
    await tab2.setItem(KEY, A_REFRESHED);
    release();
    await signingIn;
    expect(await tab1.getItem(KEY)).toBeNull();
  });

  it('renovação atrasada de outra aba não grava por cima da saída nem da conta nova', async () => {
    const { area } = memoryArea();
    const tab1 = durableSessionStorage(() => area);
    const tab2 = durableSessionStorage(() => area);
    await tab1.signingIn(() => tab1.setItem(KEY, A));
    expect(await tab2.getItem(KEY)).toBe(A);
    await tab1.signingOut(() => tab1.removeItem(KEY));
    await tab2.setItem(KEY, A_REFRESHED);
    expect(await tab1.getItem(KEY)).toBeNull();
    await tab1.signingIn(() => tab1.setItem(KEY, B));
    await tab2.setItem(KEY, A_REFRESHED);
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBe(B);
  });

  it('a renovação que falhou numa aba antiga não apaga a conta nova', async () => {
    const { area } = memoryArea();
    const tab1 = durableSessionStorage(() => area);
    const tab2 = durableSessionStorage(() => area);
    await tab1.signingIn(() => tab1.setItem(KEY, A));
    expect(await tab2.getItem(KEY)).toBe(A);
    await tab1.signingIn(() => tab1.setItem(KEY, B));
    // The SDK in tab 2 drops the session whose refresh failed.
    await tab2.removeItem(KEY);
    expect(await tab1.getItem(KEY)).toBe(B);
  });

  it('entrar durante uma saída em andamento espera a remoção e salva a conta nova', async () => {
    const { area } = memoryArea();
    const tab = durableSessionStorage(() => area);
    await tab.signingIn(() => tab.setItem(KEY, A));
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const signingOut = tab.signingOut(async () => {
      await gate;
      await tab.removeItem(KEY);
    });
    const signingIn = tab.signingIn(() => tab.setItem(KEY, B));
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    await Promise.all([signingOut, signingIn]);
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBe(B);
  });

  it('remoção que falha: a renovação atrasada da mesma aba não regrava, nem depois de o banco voltar', async () => {
    const { area } = memoryArea();
    const tab = durableSessionStorage(() => area);
    await tab.signingIn(() => tab.setItem(KEY, A));
    writesFail();
    await expect(tab.signingOut(() => tab.removeItem(KEY))).rejects.toThrow();
    failSessionStoreForTests(null);
    await tab.setItem(KEY, A_REFRESHED);
    expect(await tab.getItem(KEY)).toBeNull();
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBeNull();
  });

  it('remoção que falha: a renovação atrasada de outra aba não regrava nem limpa a nota', async () => {
    const { area } = memoryArea();
    const tab1 = durableSessionStorage(() => area);
    const tab2 = durableSessionStorage(() => area);
    await tab1.signingIn(() => tab1.setItem(KEY, A));
    expect(await tab2.getItem(KEY)).toBe(A);
    writesFail();
    await expect(tab1.signingOut(() => tab1.removeItem(KEY))).rejects.toThrow();
    failSessionStoreForTests(null);
    await tab2.setItem(KEY, A_REFRESHED);
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBeNull();
  });

  it('remoção que falha e conta nova em outra aba antes de reabrir: a nota antiga não apaga B', async () => {
    const { area } = memoryArea();
    const tab1 = durableSessionStorage(() => area);
    await tab1.signingIn(() => tab1.setItem(KEY, A));
    writesFail();
    await expect(tab1.signingOut(() => tab1.removeItem(KEY))).rejects.toThrow();
    failSessionStoreForTests(null);
    // B signs in on another tab; its note cleanup fails, so the old note stays.
    const tab2 = durableSessionStorage(() => area);
    writesFail('pending');
    await tab2.signingIn(() => tab2.setItem(KEY, B));
    failSessionStoreForTests(null);
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBe(B);
  });

  it('a nota de saída pendente fica num banco à parte e vale ao reabrir', async () => {
    // localStorage refuses writes here, so only the separate database can keep the note.
    const { area } = memoryArea({ writable: false });
    const tab = durableSessionStorage(() => area);
    await tab.signingIn(() => tab.setItem(KEY, A));
    writesFail();
    await expect(tab.signingOut(() => tab.removeItem(KEY))).rejects.toThrow();
    expect(tab.removalNoted()).toBe(true);
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBeNull();
    await closeSessionStoreForTests();
    expect(await durableSessionStorage(() => area).getItem(KEY)).toBeNull();
  });

  it('se nem a nota pode ser gravada, a remoção diz que não ficou anotada', async () => {
    const { area } = memoryArea({ writable: false });
    const tab = durableSessionStorage(() => area);
    await tab.signingIn(() => tab.setItem(KEY, A));
    everythingFails();
    await expect(tab.signingOut(() => tab.removeItem(KEY))).rejects.toThrow();
    expect(tab.removalNoted()).toBe(false);
    expect(await tab.getItem(KEY)).toBeNull();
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

describe('links de confirmação e de senha no Android (PKCE)', () => {
  /** A client of the Android app: each call is the app opened again. `sent` keeps each request. */
  function androidRun() {
    const sent: { path: string; body: Record<string, string> }[] = [];
    const client = createClient('https://sun.test', 'anon', {
      auth: {
        storage: durableSessionStorage(() => null),
        storageKey: KEY,
        flowType: 'pkce',
        detectSessionInUrl: false,
        autoRefreshToken: false,
      },
      global: {
        fetch: async (input, init) => {
          const url = new URL(String(input));
          sent.push({ path: url.pathname, body: JSON.parse(String(init?.body ?? '{}')) });
          return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
        },
      },
    }) as unknown as SupabaseClient;
    return { client, sent, auth: createAuthController(client, { native: true }) };
  }
  const challengeOf = async (verifier: string) => {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return Buffer.from(hash).toString('base64url');
  };

  it.each(['resetPassword', 'resendConfirmation'] as const)(
    'cadastro, app reaberto e %s: o link novo é trocado com a chave do pedido novo',
    async (request) => {
      const first = androidRun();
      await first.auth.signUpWithEmail('ana@ejemplo.com', 'contraseña-1');
      await closeSessionStoreForTests();

      const second = androidRun();
      expect(await second.auth[request]('ana@ejemplo.com')).toEqual({ ok: true });
      await closeSessionStoreForTests();

      // The link can also open the app from scratch.
      const third = androidRun();
      await third.client.auth.exchangeCodeForSession('code');
      const verifier = third.sent.at(-1)?.body.code_verifier ?? '';
      expect(await challengeOf(verifier)).toBe(second.sent.at(-1)?.body.code_challenge);
    },
  );
});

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
});

// With the real Supabase client; only the network is replaced. A starts in localStorage, as for
// someone signed in before this update.
describe('combinações com o cliente real do Supabase', () => {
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

  /**
   * A small Auth server: live sessions, sign-in answers with a new one, /user answers 403 for a
   * session it ended, and the global sign-out can be held back until the test lets it go.
   */
  function authServer({ holdLogout = false } = {}) {
    const live = new Map<string, string>([['fictional-access', 'u-real']]);
    const ids: Record<string, string> = {
      'a@example.invalid': 'u-real',
      'b@example.invalid': 'u-b',
    };
    let n = 0;
    let release: () => void = () => {};
    const released = holdLogout
      ? new Promise<void>((resolve) => (release = resolve))
      : Promise.resolve();
    const calls: string[] = [];
    const bearerOf = (init?: RequestInit) =>
      new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? '';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push(url);
      if (url.includes('/auth/v1/logout')) {
        const user = live.get(bearerOf(init));
        await released;
        for (const [token, owner] of [...live]) if (owner === user) live.delete(token);
        return new Response(null, { status: 204 });
      }
      if (url.includes('/auth/v1/user')) {
        const id = live.get(bearerOf(init));
        return id
          ? new Response(JSON.stringify({ id, aud: 'authenticated' }), { status: 200 })
          : new Response(JSON.stringify({ code: 403, msg: 'session_not_found' }), {
              status: 403,
            });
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
            user: { id, aud: 'authenticated', email, email_confirmed_at: '2026-12-01T00:00:00Z' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const logouts = () => calls.filter((u) => u.includes('/auth/v1/logout'));
    const signIns = () => calls.filter((u) => u.includes('/auth/v1/token'));
    return { live, release, fetchMock, logouts, signIns };
  }

  function setup(server = authServer()) {
    const { data, area } = memoryArea();
    data.set(STORAGE_KEY, legacySession());
    const open = () => {
      const storage = durableSessionStorage(() => area);
      const client = createClient(URL_BASE, 'fictional-anon-key', {
        auth: {
          persistSession: true,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storage,
        },
        global: { fetch: server.fetchMock as unknown as typeof fetch },
      }) as unknown as SupabaseClient;
      return { client, storage };
    };
    /** Closes the app (Chrome closed by force) and opens it again. */
    const reopen = async () => {
      await closeSessionStoreForTests();
      data.set(STORAGE_KEY, legacySession());
      return open().client;
    };
    return { server, data, area, open, reopen, ...open() };
  }

  const userOf = async (client: SupabaseClient) =>
    (await client.auth.getSession()).data.session?.user.id ?? null;

  function controller(
    { client, storage }: ReturnType<ReturnType<typeof setup>['open']>,
    options: Parameters<typeof createAuthController>[1] = {},
  ) {
    const notSaved = vi.fn();
    const ctrl = createAuthController(client, { native: false, session: storage, ...options });
    ctrl.onSignOutNotSaved?.(notSaved);
    return { ctrl, notSaved };
  }

  it('sair com resposta, sem resposta, com erro 500 e sem internet: um pedido só (nenhum offline) e A não volta', async () => {
    for (const mode of ['ok', 'silent', 'error', 'offline'] as const) {
      vi.stubGlobal('navigator', { onLine: mode !== 'offline' });
      const server = authServer();
      if (mode === 'silent') server.fetchMock.mockImplementation(() => new Promise(() => {}));
      if (mode === 'error')
        server.fetchMock.mockImplementation(
          async () => new Response(JSON.stringify({ msg: 'boom' }), { status: 500 }),
        );
      const tab = setup(server);
      expect(await userOf(tab.client)).toBe('u-real');
      const { ctrl } = controller(tab, { serverSignOutWaitMs: 50 });
      expect(await ctrl.signOut()).toEqual({ ok: true });
      expect(
        server.fetchMock.mock.calls.filter(([u]) => String(u).includes('/logout')),
      ).toHaveLength(mode === 'offline' ? 0 : 1);
      vi.stubGlobal('navigator', { onLine: true });
      expect(await userOf(await tab.reopen())).toBeNull();
      await closeSessionStoreForTests();
      await deleteDb('sun-auth');
      await deleteDb('sun-auth-pending');
    }
  });

  it('A sai e B entra antes da resposta; Chrome fechado logo depois: B continua e A não volta', async () => {
    const tab = setup(authServer({ holdLogout: true }));
    const { ctrl } = controller(tab, { serverSignOutWaitMs: 20, signInWaitMs: 0 });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(await ctrl.signInWithEmail('b@example.invalid', 'fictional')).toEqual({ ok: true });
    const reopened = await tab.reopen();
    expect(await userOf(reopened)).toBe('u-b');
    tab.server.release();
    await flush();
    expect(tab.server.logouts()).toHaveLength(1);
    expect(tab.server.live.has('fictional-access')).toBe(false);
    expect(await userOf(await tab.reopen())).toBe('u-b');
  });

  it('A sai e entra de novo antes da resposta: a entrada espera, e a saída atrasada não derruba a sessão nova', async () => {
    const tab = setup(authServer({ holdLogout: true }));
    const { ctrl } = controller(tab, { serverSignOutWaitMs: 20 });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    const signingIn = ctrl.signInWithEmail('a@example.invalid', 'fictional');
    await flush();
    expect(tab.server.signIns()).toHaveLength(0);
    tab.server.release();
    expect(await signingIn).toEqual({ ok: true });
    const session = (await (await tab.reopen()).auth.getSession()).data.session;
    expect(session?.user.id).toBe('u-real');
    expect(tab.server.live.get(session!.access_token)).toBe('u-real');
  });

  it('sair sem internet com a exclusão abortada: aviso, sessão escondida, e ao reabrir A não volta', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const tab = setup();
    expect(await userOf(tab.client)).toBe('u-real');
    const { ctrl, notSaved } = controller(tab);
    writesFail();
    expect(await ctrl.signOut()).toEqual({ ok: false, message: SIGN_OUT_NOT_SAVED });
    expect(notSaved).toHaveBeenCalled();
    expect(await userOf(tab.client)).toBeNull();
    expect(await userOf(await tab.reopen())).toBeNull();
    expect(await userOf(await tab.reopen())).toBeNull();
  });

  it('exclusão abortada, banco volta com o app aberto e renovação atrasada: A não volta', async () => {
    const tab = setup();
    expect(await userOf(tab.client)).toBe('u-real');
    const otherTab = tab.open();
    expect(await userOf(otherTab.client)).toBe('u-real');
    const { ctrl } = controller(tab);
    writesFail();
    expect(await ctrl.signOut()).toEqual({ ok: false, message: SIGN_OUT_NOT_SAVED });
    failSessionStoreForTests(null);
    const late = JSON.stringify({ ...JSON.parse(legacySession()), access_token: 'late' });
    await tab.storage.setItem(STORAGE_KEY, late);
    await otherTab.storage.setItem(STORAGE_KEY, late);
    expect(await userOf(tab.client)).toBeNull();
    expect(await userOf(await tab.reopen())).toBeNull();
  });

  it('IndexedDB indisponível por um tempo: sair avisa, B não entra (mensagem própria) e A não volta', async () => {
    const tab = setup();
    expect(await userOf(tab.client)).toBe('u-real');
    const { ctrl, notSaved } = controller(tab);
    everythingFails();
    expect(await ctrl.signOut()).toEqual({ ok: false, message: SIGN_OUT_NOT_SAVED });
    expect(notSaved).toHaveBeenCalled();
    expect(await ctrl.signInWithEmail('b@example.invalid', 'fictional')).toEqual({
      ok: false,
      message: SESSION_NOT_SAVED,
    });
    expect(await userOf(tab.client)).toBeNull();
    failSessionStoreForTests(null);
    expect(await userOf(await tab.reopen())).toBeNull();
  });

  it('renovação atrasada de outra aba depois da saída: A não volta', async () => {
    const tab = setup();
    const otherTab = tab.open();
    const seen = await otherTab.storage.getItem(STORAGE_KEY);
    expect(seen).not.toBeNull();
    const { ctrl } = controller(tab);
    expect(await ctrl.signOut()).toEqual({ ok: true });
    await otherTab.storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...JSON.parse(seen!), access_token: 'late' }),
    );
    expect(await userOf(await tab.reopen())).toBeNull();
  });

  it('gravação de B abortada: o login não aparece como feito e nada volta ao reabrir', async () => {
    const tab = setup();
    const { ctrl } = controller(tab);
    expect(await ctrl.signOut()).toEqual({ ok: true });
    writesFail();
    expect(await ctrl.signInWithEmail('b@example.invalid', 'fictional')).toEqual({
      ok: false,
      message: SESSION_NOT_SAVED,
    });
    expect(await userOf(tab.client)).toBeNull();
    failSessionStoreForTests(null);
    expect(await userOf(await tab.reopen())).toBeNull();
  });

  it('B entra e o app fecha no meio da gravação seguinte (renovação): B continua', async () => {
    const tab = setup();
    const { ctrl } = controller(tab);
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(await ctrl.signInWithEmail('b@example.invalid', 'fictional')).toEqual({ ok: true });
    writesFail();
    const session = (await tab.client.auth.getSession()).data.session!;
    await expect(
      tab.storage.setItem(STORAGE_KEY, JSON.stringify({ ...session, access_token: 'b-2' })),
    ).rejects.toThrow();
    expect(await userOf(await tab.reopen())).toBe('u-b');
  });

  it('apagar a conta com a limpeza local falhando: mostra o mesmo aviso e A não volta', async () => {
    const tab = setup();
    expect(await userOf(tab.client)).toBe('u-real');
    const { ctrl, notSaved } = controller(tab);
    writesFail();
    expect(await ctrl.forgetDeletedAccount!()).toBe(false);
    expect(notSaved).toHaveBeenCalled();
    expect(await userOf(tab.client)).toBeNull();
    expect(await userOf(await tab.reopen())).toBeNull();
  });

  it('sessão encerrada no servidor e limpeza local falhando: mostra o aviso e A não volta', async () => {
    const tab = setup();
    expect(await userOf(tab.client)).toBe('u-real');
    tab.server.live.clear();
    const { ctrl, notSaved } = controller(tab);
    writesFail();
    expect((await ctrl.getUser())?.id).toBe('u-real');
    // Each failed removal is tried three times, for each of the SDK's keys: allow a few seconds.
    for (let i = 0; i < 200 && !notSaved.mock.calls.length; i++) await flush();
    expect(notSaved).toHaveBeenCalled();
    expect(await userOf(tab.client)).toBeNull();
    expect(await userOf(await tab.reopen())).toBeNull();
  }, 10_000);
});
