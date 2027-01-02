import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@sun/data';
import { createAuthController, createBrowserSupabaseClient } from '../src/data/auth';
import { ANDROID_AUTH_REDIRECT, androidCallback, webAuthCallback } from '../src/data/authCallback';
import { createDebugAccountGuard } from '../src/data/debugAccountGuard';

describe('Supabase Auth controller (F3-2 / F3-7)', () => {
  it('stays safely disabled when env vars are missing', async () => {
    expect(createBrowserSupabaseClient('', '')).toBeNull();
    const ctrl = createAuthController(null);
    expect(ctrl.configured).toBe(false);
    expect(await ctrl.getUser()).toBeNull();
    expect(await ctrl.signInWithGoogle()).toEqual({ ok: false, message: 'not_configured' });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(await ctrl.deleteAccount()).toEqual({ ok: true });
  });

  it('delegates Google OAuth, email auth, recovery, signOut and deleteAccount to SupabaseClient', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const fakeAuth = {
      getSession: vi.fn().mockResolvedValue({
        data: {
          session: {
            user: {
              id: 'u-1',
              email: 'laura@correo.py',
              user_metadata: { full_name: 'Dra. Laura Giménez' },
            },
          },
        },
      }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
      signUp: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      signInWithPassword: vi
        .fn()
        .mockResolvedValue({ data: { user: confirmedUser, session }, error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
      resend: vi.fn().mockResolvedValue({ error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    };
    const fakeClient = { auth: fakeAuth, rpc } as unknown as SupabaseClient;

    const ctrl = createAuthController(fakeClient);
    expect(ctrl.configured).toBe(true);

    const user = await ctrl.getUser();
    expect(user).toEqual({
      id: 'u-1',
      email: 'laura@correo.py',
      name: 'Dra. Laura Giménez',
    });

    expect(await ctrl.signInWithGoogle()).toEqual({ ok: true });
    expect(fakeAuth.signInWithOAuth).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'google' }),
    );

    expect(await ctrl.signUpWithEmail('laura@correo.py', '12345678')).toEqual({
      ok: true,
      needsConfirmation: true,
    });
    expect(await ctrl.signInWithEmail('laura@correo.py', '12345678')).toEqual({ ok: true });
    expect(await ctrl.resetPassword('laura@correo.py')).toEqual({ ok: true });
    expect(await ctrl.resendConfirmation('laura@correo.py')).toEqual({ ok: true });

    expect(await ctrl.deleteAccount()).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('delete_my_account');
    expect(fakeAuth.signOut).toHaveBeenCalled();
  });
});

const confirmedUser = { id: 'u-1', email: 'test@example.invalid' };
const session = { user: confirmedUser };

function fakeSessionClient() {
  let notify: ((event: string, session: unknown) => void) | undefined;
  const auth = {
    initialize: vi.fn().mockResolvedValue({ error: null }),
    getSession: vi.fn().mockResolvedValue({ data: { session } }),
    onAuthStateChange: vi.fn((fn: typeof notify) => {
      notify = fn;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    updateUser: vi.fn().mockResolvedValue({ error: null }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    signInWithOAuth: vi.fn().mockResolvedValue({
      data: { url: 'https://example.invalid/auth/v1/authorize' },
      error: null,
    }),
    signUp: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    signInWithPassword: vi
      .fn()
      .mockResolvedValue({ data: { user: confirmedUser, session }, error: null }),
    resend: vi.fn().mockResolvedValue({ error: null }),
    resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
    exchangeCodeForSession: vi.fn().mockResolvedValue({ data: { session }, error: null }),
  };
  return {
    auth,
    client: { auth } as unknown as SupabaseClient,
    emit: (event: string, payload: unknown = session) => notify?.(event, payload),
  };
}

function browserAt(url: string) {
  const location = new URL(url);
  const data = new Map<string, string>();
  const replaceState = vi.fn();
  vi.stubGlobal('window', {
    location,
    history: { replaceState, state: null },
    localStorage: {
      setItem: (key: string, value: string) => data.set(key, value),
      getItem: (key: string) => data.get(key) ?? null,
      removeItem: (key: string) => data.delete(key),
    },
  });
  return { replaceState };
}

function nativeBridge(url?: string) {
  let callback: (event: { url?: string }) => void;
  const remove = vi.fn().mockResolvedValue(undefined);
  return {
    bridge: {
      getCallback: vi.fn().mockResolvedValue({ url }),
      openBrowser: vi.fn().mockResolvedValue(undefined),
      openMail: vi.fn().mockResolvedValue(undefined),
      addListener: vi.fn(async (_event: 'callback', handler: typeof callback) => {
        callback = handler;
        return { remove };
      }),
    },
    emit: (href: string) => callback({ url: href }),
    remove,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('debug fictional-account guard', () => {
  it('allows an explicitly fictional email through email auth and session restore', async () => {
    const { auth, client, emit } = fakeSessionClient();
    const ctrl = createAuthController(client, {
      debugGuard: createDebugAccountGuard({
        enabled: true,
        allowedUserIds: ['u-1'],
        allowedEmails: ['test@example.invalid'],
      }),
    });
    const listener = vi.fn();
    ctrl.subscribe(listener);
    expect(await ctrl.signInWithEmail(' TEST@example.invalid ', 'example-pass')).toEqual({
      ok: true,
    });
    expect(await ctrl.signUpWithEmail('test@example.invalid', 'example-pass')).toEqual({
      ok: true,
      needsConfirmation: true,
    });
    emit('SIGNED_IN');
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u-1', email: 'test@example.invalid' }),
      'SIGNED_IN',
    );
    expect(await ctrl.getUser()).toEqual(expect.objectContaining({ id: 'u-1' }));
    expect(auth.signInWithPassword).toHaveBeenCalled();
  });

  it('blocks unauthorised email flows and clears an automatically restored session', async () => {
    const { auth, client, emit } = fakeSessionClient();
    const ctrl = createAuthController(client, {
      debugGuard: createDebugAccountGuard({ enabled: true, allowedUserIds: ['fictional-only'] }),
    });
    const listener = vi.fn();
    ctrl.subscribe(listener);
    expect(await ctrl.signInWithEmail('real-looking@example.com', 'example-pass')).toEqual({
      ok: false,
      message: 'debug_identity_blocked',
    });
    expect(await ctrl.signUpWithEmail('real-looking@example.com', 'example-pass')).toEqual({
      ok: false,
      message: 'debug_identity_blocked',
    });
    expect(await ctrl.resetPassword('real-looking@example.com')).toEqual({
      ok: false,
      message: 'debug_identity_blocked',
    });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(await ctrl.getUser()).toBeNull();
    expect(auth.signOut).not.toHaveBeenCalled();
    emit('SIGNED_IN');
    expect(listener).toHaveBeenLastCalledWith(null, 'SIGNED_IN');
    expect(await ctrl.signInWithGoogle()).toEqual({ ok: false, message: 'debug_identity_blocked' });
  });

  it('rejects native callback session restoration until its fictional identity is allowed', async () => {
    const { auth, client } = fakeSessionClient();
    const { bridge } = nativeBridge(`${ANDROID_AUTH_REDIRECT}?code=fictional`);
    const ctrl = createAuthController(client, {
      native: true,
      bridge,
      debugGuard: createDebugAccountGuard({ enabled: true, allowedUserIds: ['other-fictional'] }),
    });
    const stop = ctrl.watchCallbacks(vi.fn());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(await ctrl.getUser()).toBeNull();
    expect(auth.signOut).not.toHaveBeenCalled();
    stop();
  });

  it('rejects a successful SDK login when its returned session belongs to another identity', async () => {
    const { auth, client } = fakeSessionClient();
    auth.signInWithPassword.mockResolvedValueOnce({
      data: {
        user: { id: 'other-id', email: 'other@example.invalid' },
        session: { user: { id: 'other-id', email: 'other@example.invalid' } },
      },
      error: null,
    });
    const ctrl = createAuthController(client, {
      debugGuard: createDebugAccountGuard({
        enabled: true,
        allowedUserIds: ['u-1'],
        allowedEmails: ['test@example.invalid'],
      }),
    });
    expect(await ctrl.signInWithEmail('test@example.invalid', 'example-pass')).toEqual({
      ok: false,
      message: 'debug_identity_blocked',
    });
  });
  it('rejects a session whose id and email belong to different fictional allowlist entries', async () => {
    const { client, emit } = fakeSessionClient();
    const ctrl = createAuthController(client, {
      debugGuard: createDebugAccountGuard({
        enabled: true,
        allowedUserIds: ['u-1'],
        allowedEmails: ['other@example.invalid'],
      }),
    });
    const listener = vi.fn();
    ctrl.subscribe(listener);
    for (const event of [
      'INITIAL_SESSION',
      'SIGNED_IN',
      'TOKEN_REFRESHED',
      'PASSWORD_RECOVERY',
    ] as const)
      emit(event);
    expect(listener).toHaveBeenLastCalledWith(null, 'PASSWORD_RECOVERY');
    expect(await ctrl.getUser()).toBeNull();
  });
  it('is disabled unless explicitly enabled, preserving production authentication', async () => {
    const { client } = fakeSessionClient();
    const ctrl = createAuthController(client, {
      debugGuard: createDebugAccountGuard({ enabled: false, allowedUserIds: [] }),
    });
    expect(await ctrl.signInWithEmail('any@example.invalid', 'example-pass')).toEqual({ ok: true });
  });
});

describe('additional debug account confirmed by the server', () => {
  const extraUser = { id: 'extra-1', email: 'extra@example.invalid' };
  const extraSession = { access_token: 'token-1', user: extraUser };
  const serverUser = { ...extraUser, email_confirmed_at: '2026-01-01T00:00:00Z' };
  const debugGuard = createDebugAccountGuard({
    enabled: true,
    allowedUserIds: ['u-1'],
    allowedEmails: ['test@example.invalid'],
    allowedExtraEmails: ['extra@example.invalid'],
  });

  function setup() {
    const { auth, client, emit } = fakeSessionClient();
    const getUser = vi.fn().mockResolvedValue({ data: { user: serverUser }, error: null });
    Object.assign(auth, { getUser });
    auth.getSession.mockResolvedValue({ data: { session: extraSession } });
    auth.signInWithPassword.mockResolvedValue({
      data: { user: extraUser, session: extraSession },
      error: null,
    });
    const ctrl = createAuthController(client, { debugGuard });
    const listener = vi.fn();
    ctrl.subscribe(listener);
    return { auth, client, emit, getUser, ctrl, listener };
  }

  it('opens login, restore and events only after a server confirmation each time', async () => {
    const { auth, ctrl, emit, getUser, listener } = setup();
    emit('SIGNED_IN', extraSession);
    expect(listener).not.toHaveBeenCalled();
    expect(await ctrl.signInWithEmail('extra@example.invalid', 'example-pass')).toEqual({
      ok: true,
    });
    expect(await ctrl.getUser()).toEqual(expect.objectContaining({ id: 'extra-1' }));
    expect(listener).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'extra-1' }),
      'SIGNED_IN',
    );
    expect(getUser.mock.calls).toEqual([['token-1'], ['token-1'], ['token-1']]);
    const refreshed = { ...extraSession, access_token: 'token-2' };
    auth.getSession.mockResolvedValue({ data: { session: refreshed } });
    emit('TOKEN_REFRESHED', refreshed);
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2));
    expect(getUser).toHaveBeenLastCalledWith('token-2');
  });

  it.each([
    ['token of another account', { data: { user: { ...serverUser, id: 'u-1' } }, error: null }],
    [
      'another email',
      { data: { user: { ...serverUser, email: 'test@example.invalid' } }, error: null },
    ],
    ['unconfirmed email', { data: { user: extraUser }, error: null }],
    ['invalid token', { data: { user: null }, error: { message: 'bad_jwt' } }],
    ['no connection', new Error('offline')],
  ])('blocks login, restore and events: %s', async (_case, response) => {
    const { auth, ctrl, emit, getUser, listener } = setup();
    if (response instanceof Error) getUser.mockRejectedValue(response);
    else getUser.mockResolvedValue(response);
    const denied = { ok: false, message: 'debug_identity_blocked' };
    expect(await ctrl.getUser()).toBeNull();
    expect(await ctrl.signInWithEmail('extra@example.invalid', 'example-pass')).toEqual(denied);
    auth.signUp.mockResolvedValueOnce({ data: { session: extraSession }, error: null } as never);
    expect(await ctrl.signUpWithEmail('extra@example.invalid', 'example-pass')).toEqual(denied);
    expect(await ctrl.updatePassword('example-pass')).toEqual(denied);
    for (const event of ['INITIAL_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED']) {
      listener.mockClear();
      emit(event, extraSession);
      await vi.waitFor(() => expect(listener).toHaveBeenCalledExactlyOnceWith(null, event));
    }
  });

  it.each([
    ['connection lost', () => Promise.reject(new Error('offline'))],
    [
      'session revoked',
      () => Promise.resolve({ data: { user: null }, error: { message: 'session_not_found' } }),
    ],
  ])('does not reuse an earlier confirmation of the same token: %s', async (_case, fail) => {
    const { client, ctrl, emit, getUser, listener } = setup();
    expect(await ctrl.getUser()).toEqual(expect.objectContaining({ id: 'extra-1' }));
    getUser.mockImplementation(fail);
    expect(await ctrl.getUser()).toBeNull();
    emit('SIGNED_IN', extraSession);
    await vi.waitFor(() => expect(listener).toHaveBeenLastCalledWith(null, 'SIGNED_IN'));
    expect(await createAuthController(client, { debugGuard }).getUser()).toBeNull();
    expect(getUser).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['signed out', null],
    ['changed to another account', session],
    ['replaced by another token', { ...extraSession, access_token: 'token-2' }],
  ])('keeps a pending restore closed when the session is %s', async (_case, next) => {
    const { auth, ctrl, getUser } = setup();
    let answer!: (value: unknown) => void;
    getUser.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const pending = ctrl.getUser();
    await vi.waitFor(() => expect(getUser).toHaveBeenCalledOnce());
    auth.getSession.mockResolvedValue({ data: { session: next } } as never);
    answer({ data: { user: serverUser }, error: null });
    expect(await pending).toBeNull();
  });

  it('never opens a locally declared identity without a token', async () => {
    const { auth, ctrl, emit, getUser, listener } = setup();
    auth.getSession.mockResolvedValue({ data: { session: { user: extraUser } } } as never);
    expect(await ctrl.getUser()).toBeNull();
    emit('INITIAL_SESSION', { user: extraUser });
    expect(listener).toHaveBeenCalledExactlyOnceWith(null, 'INITIAL_SESSION');
    expect(getUser).not.toHaveBeenCalled();
  });

  it('closes the previous account while checking and ignores a late answer after sign-out', async () => {
    const { emit, getUser, listener } = setup();
    let answer!: (value: unknown) => void;
    getUser.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    emit('SIGNED_IN', session);
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'u-1' }), 'SIGNED_IN');
    emit('SIGNED_IN', extraSession);
    expect(listener).toHaveBeenLastCalledWith(null, 'SIGNED_IN');
    emit('SIGNED_OUT', null);
    answer({ data: { user: serverUser }, error: null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(listener).toHaveBeenCalledTimes(3);
    expect(listener).toHaveBeenLastCalledWith(null, 'SIGNED_OUT');
  });

  it('keeps the pinned account working without a server call', async () => {
    const { auth, ctrl, getUser } = setup();
    auth.getSession.mockResolvedValue({ data: { session } } as never);
    expect(await ctrl.getUser()).toEqual(expect.objectContaining({ id: 'u-1' }));
    expect(getUser).not.toHaveBeenCalled();
  });
});

describe('Android and web authentication callbacks', () => {
  it('opens native Google sign-in outside the WebView and supplies the same redirect for all emails', async () => {
    const { auth, client } = fakeSessionClient();
    const { bridge } = nativeBridge();
    const ctrl = createAuthController(client, { native: true, bridge });
    expect(await ctrl.signInWithGoogle()).toEqual({ ok: true });
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: ANDROID_AUTH_REDIRECT,
        queryParams: { prompt: 'select_account' },
        skipBrowserRedirect: true,
      },
    });
    expect(bridge.openBrowser).toHaveBeenCalledWith({
      url: 'https://example.invalid/auth/v1/authorize',
    });
    await ctrl.signUpWithEmail(' test@example.invalid ', 'example-pass');
    await ctrl.resendConfirmation('test@example.invalid');
    await ctrl.resetPassword('test@example.invalid');
    expect(auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'test@example.invalid',
        options: {
          emailRedirectTo: ANDROID_AUTH_REDIRECT,
          data: { sun_signup_onboarding: 1 },
        },
      }),
    );
    expect(auth.resend).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'signup',
        options: { emailRedirectTo: ANDROID_AUTH_REDIRECT },
      }),
    );
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('test@example.invalid', {
      redirectTo: ANDROID_AUTH_REDIRECT,
    });
    bridge.openBrowser.mockRejectedValueOnce(new Error());
    expect(await ctrl.signInWithGoogle()).toEqual({ ok: false, message: 'external_browser' });
  });

  it('recognizes app signup on confirmation and when the confirmed session resumes', async () => {
    const { auth, client, emit } = fakeSessionClient();
    const ctrl = createAuthController(client);
    const listener = vi.fn();
    ctrl.subscribe(listener);
    const newSession = {
      user: { ...confirmedUser, user_metadata: { sun_signup_onboarding: 1 } },
    };
    const existingUser = { ...confirmedUser, name: null };
    const signupUser = { ...existingUser, signupOnboarding: true };
    emit('SIGNED_IN', newSession);
    expect(listener).toHaveBeenCalledWith(signupUser, 'SIGNED_IN');
    auth.getSession.mockResolvedValueOnce({ data: { session: newSession } });
    expect(await ctrl.getUser()).toEqual(signupUser);
    expect(await ctrl.getUser()).toEqual(existingUser);
  });

  it('exchanges cold and warm codes once and reports rejected or expired links', async () => {
    const { auth, client } = fakeSessionClient();
    const cold = `${ANDROID_AUTH_REDIRECT}?code=cold`;
    const { bridge, emit, remove } = nativeBridge(cold);
    const ctrl = createAuthController(client, { native: true, bridge });
    const reportError = vi.fn();
    const cleanup = ctrl.watchCallbacks(reportError);
    await vi.waitFor(() => expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('cold'));
    emit(cold);
    emit(`${ANDROID_AUTH_REDIRECT}?code=warm`);
    await vi.waitFor(() => expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2));
    expect(auth.exchangeCodeForSession).toHaveBeenLastCalledWith('warm');
    emit('https://example.invalid/auth/callback?code=ignored');
    emit(`${ANDROID_AUTH_REDIRECT}?error=access_denied&error_code=otp_expired`);
    expect(reportError).toHaveBeenCalledOnce();
    auth.exchangeCodeForSession.mockResolvedValueOnce({ error: { message: 'expired' } });
    emit(`${ANDROID_AUTH_REDIRECT}?code=expired`);
    await vi.waitFor(() => expect(reportError).toHaveBeenCalledTimes(2));
    cleanup();
    await vi.waitFor(() => expect(remove).toHaveBeenCalledOnce());
    emit(`${ANDROID_AUTH_REDIRECT}?code=after-close`);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(3);
  });

  it('acknowledges cold-start callbacks after exchange, recovers failed ack on same controller, and serializes queued codes', async () => {
    const { auth, client } = fakeSessionClient();
    const queue = [`${ANDROID_AUTH_REDIRECT}?code=cold-1`, `${ANDROID_AUTH_REDIRECT}?code=cold-2`];
    let listener: ((event: { url?: string }) => void) | undefined;
    const order: string[] = [];
    const bridge = {
      getCallback: vi.fn(async () => ({ url: queue[0] })),
      ackCallback: vi.fn(async ({ url }: { url: string }) => {
        if (queue[0] === url) queue.shift();
        return { url: queue[0] };
      }),
      openBrowser: vi.fn().mockResolvedValue(undefined),
      openMail: vi.fn().mockResolvedValue(undefined),
      addListener: vi.fn(async (_event: 'callback', fn: (event: { url?: string }) => void) => {
        listener = fn;
        return { remove: vi.fn().mockResolvedValue(undefined) };
      }),
    };

    let releaseFirst!: () => void;
    auth.exchangeCodeForSession.mockImplementation(
      (code: string) =>
        new Promise((resolve) => {
          order.push(`start:${code}`);
          if (code === 'cold-1') {
            releaseFirst = () => {
              order.push(`end:${code}`);
              resolve({ data: { session }, error: null });
            };
          } else {
            order.push(`end:${code}`);
            resolve({ data: { session }, error: null });
          }
        }),
    );

    // Watcher 1 stops mid-exchange; first ack fails while no watcher is active.
    bridge.ackCallback.mockRejectedValueOnce(new Error('ack_failed'));
    const ctrl = createAuthController(client, { native: true, bridge });
    const stop1 = ctrl.watchCallbacks(vi.fn());
    await vi.waitFor(() => expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('cold-1'));
    stop1();

    releaseFirst();
    await vi.waitFor(() => expect(bridge.ackCallback).toHaveBeenCalledTimes(1));

    // Watcher 2 mounts on the SAME controller: retries failed ack without re-exchanging cold-1, then drains cold-2.
    const err2 = vi.fn();
    const stop2 = ctrl.watchCallbacks(err2);
    await vi.waitFor(() => expect(bridge.ackCallback).toHaveBeenCalledTimes(3));
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
    expect(auth.exchangeCodeForSession).toHaveBeenNthCalledWith(1, 'cold-1');
    expect(auth.exchangeCodeForSession).toHaveBeenNthCalledWith(2, 'cold-2');
    expect(queue).toEqual([]);

    // Watcher 3 mounting mid-exchange on the SAME controller does not duplicate in-flight exchange.
    let releaseWarm1!: () => void;
    queue.push(`${ANDROID_AUTH_REDIRECT}?code=ser-1`, `${ANDROID_AUTH_REDIRECT}?code=ser-2`);
    auth.exchangeCodeForSession.mockImplementation((code: string) => {
      order.push(`start:${code}`);
      if (code === 'ser-1') {
        return new Promise((resolve) => {
          releaseWarm1 = () => {
            order.push(`end:${code}`);
            resolve({ data: { session }, error: null });
          };
        });
      }
      order.push(`end:${code}`);
      return Promise.resolve({ data: { session }, error: null });
    });
    listener?.({ url: queue[0] });
    listener?.({ url: queue[1] });
    await vi.waitFor(() => expect(order).toContain('start:ser-1'));
    expect(order).not.toContain('start:ser-2');
    stop2();
    const stop3 = ctrl.watchCallbacks(err2);
    releaseWarm1();
    await vi.waitFor(() => expect(order).toContain('end:ser-2'));
    expect(order.indexOf('end:ser-1')).toBeLessThan(order.indexOf('start:ser-2'));
    expect(order.filter((e) => e === 'start:ser-1')).toHaveLength(1);
    expect(err2).not.toHaveBeenCalled();
    stop3();
  });

  it('drains the next queued native callback when a watcher remounts mid-exchange', async () => {
    const { auth, client } = fakeSessionClient();
    const queue = [
      `${ANDROID_AUTH_REDIRECT}?code=remount-1`,
      `${ANDROID_AUTH_REDIRECT}?code=remount-2`,
    ];
    const bridge = {
      getCallback: vi.fn(async () => ({ url: queue[0] })),
      ackCallback: vi.fn(async ({ url }: { url: string }) => {
        if (queue[0] === url) queue.shift();
        return { url: queue[0] };
      }),
      openBrowser: vi.fn().mockResolvedValue(undefined),
      openMail: vi.fn().mockResolvedValue(undefined),
      addListener: vi.fn(async () => ({ remove: vi.fn().mockResolvedValue(undefined) })),
    };

    let releaseFirst!: () => void;
    auth.exchangeCodeForSession.mockImplementation((code: string) => {
      if (code === 'remount-1') {
        return new Promise((resolve) => {
          releaseFirst = () => resolve({ data: { session }, error: null });
        });
      }
      return Promise.resolve({ data: { session }, error: null });
    });

    const ctrl = createAuthController(client, { native: true, bridge });
    const errA = vi.fn();
    const errB = vi.fn();
    const stopA = ctrl.watchCallbacks(errA);
    await vi.waitFor(() => expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('remount-1'));

    // Watcher A unmounts and Watcher B mounts while remount-1 is still exchanging.
    stopA();
    const stopB = ctrl.watchCallbacks(errB);
    await vi.waitFor(() => expect(bridge.getCallback).toHaveBeenCalledTimes(2));

    releaseFirst();
    await vi.waitFor(() => expect(queue).toEqual([]));
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
    expect(auth.exchangeCodeForSession).toHaveBeenNthCalledWith(1, 'remount-1');
    expect(auth.exchangeCodeForSession).toHaveBeenNthCalledWith(2, 'remount-2');
    expect(errA).not.toHaveBeenCalled();
    expect(errB).not.toHaveBeenCalled();
    stopB();
  });

  it('acknowledges a distinct callback URL that reuses an already-attempted code so later items still drain', async () => {
    const { auth, client } = fakeSessionClient();
    const queue = [
      `${ANDROID_AUTH_REDIRECT}?code=dup-1`,
      `${ANDROID_AUTH_REDIRECT}?code=dup-1&extra=1`,
      `${ANDROID_AUTH_REDIRECT}?code=next-2`,
    ];
    const bridge = {
      getCallback: vi.fn(async () => ({ url: queue[0] })),
      ackCallback: vi.fn(async ({ url }: { url: string }) => {
        if (queue[0] === url) queue.shift();
        return { url: queue[0] };
      }),
      openBrowser: vi.fn().mockResolvedValue(undefined),
      openMail: vi.fn().mockResolvedValue(undefined),
      addListener: vi.fn(async () => ({ remove: vi.fn().mockResolvedValue(undefined) })),
    };

    const ctrl = createAuthController(client, { native: true, bridge });
    const onError = vi.fn();
    const stop = ctrl.watchCallbacks(onError);

    await vi.waitFor(() => expect(queue).toEqual([]));
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
    expect(auth.exchangeCodeForSession).toHaveBeenNthCalledWith(1, 'dup-1');
    expect(auth.exchangeCodeForSession).toHaveBeenNthCalledWith(2, 'next-2');
    expect(bridge.ackCallback).toHaveBeenCalledTimes(3);
    expect(onError).not.toHaveBeenCalled();
    stop();
  });

  it('restricts native returns to the exact callback and does not accept tokens or ambiguous codes', () => {
    expect(androidCallback(`${ANDROID_AUTH_REDIRECT}/extra?code=ignore`)).toBeNull();
    expect(androidCallback('com.kodaapps.sun://other/callback?code=ignore')).toBeNull();
    expect(androidCallback(`${ANDROID_AUTH_REDIRECT}#access_token=example`)).toEqual({
      invalid: true,
    });
    expect(androidCallback(`${ANDROID_AUTH_REDIRECT}?code=a&code=b`)).toEqual({ invalid: true });
  });

  it('requires a recovery session for password updates, keeps it on error and clears it after success', async () => {
    browserAt('https://example.invalid/');
    const { auth, client, emit } = fakeSessionClient();
    const ctrl = createAuthController(client, { native: true });
    const listener = vi.fn();
    ctrl.subscribe(listener);
    expect(await ctrl.updatePassword('example-pass')).toEqual({
      ok: false,
      message: 'recovery_session',
    });
    expect(auth.updateUser).not.toHaveBeenCalled();
    emit('PASSWORD_RECOVERY');
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ id: confirmedUser.id }),
      'PASSWORD_RECOVERY',
    );
    expect(createAuthController(client, { native: true }).isRecovering(confirmedUser.id)).toBe(
      true,
    );
    auth.updateUser.mockResolvedValueOnce({ error: { message: 'temporary' } });
    expect(await ctrl.updatePassword('example-pass')).toEqual({ ok: false, message: 'temporary' });
    expect(ctrl.isRecovering(confirmedUser.id)).toBe(true);
    expect(await ctrl.updatePassword('example-pass')).toEqual({ ok: true });
    expect(ctrl.isRecovering(confirmedUser.id)).toBe(false);
    emit('PASSWORD_RECOVERY');
    expect(await ctrl.cancelRecovery()).toEqual({ ok: true });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(ctrl.isRecovering(confirmedUser.id)).toBe(false);
  });

  it('changes the password of the open account only with the right current one', async () => {
    const { auth, client } = fakeSessionClient();
    const verifyPassword = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, message: 'current_password_wrong' })
      .mockResolvedValue({ ok: true });
    const ctrl = createAuthController(client, { native: false, verifyPassword });
    expect(await ctrl.changePassword!('wrong', 'example-new')).toEqual({
      ok: false,
      message: 'current_password_wrong',
    });
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(await ctrl.changePassword!('example-old', 'example-new')).toEqual({ ok: true });
    expect(verifyPassword).toHaveBeenLastCalledWith(confirmedUser.email, 'example-old');
    expect(auth.updateUser).toHaveBeenLastCalledWith({
      password: 'example-new',
      current_password: 'example-old',
    });
    // A Google account has no current password to check.
    expect(await ctrl.changePassword!(null, 'example-new')).toEqual({ ok: true });
    expect(verifyPassword).toHaveBeenCalledTimes(2);
    expect(auth.updateUser).toHaveBeenLastCalledWith({ password: 'example-new' });
    auth.updateUser.mockResolvedValueOnce({ error: { code: 'same_password', message: 'x' } });
    expect(await ctrl.changePassword!('example-old', 'example-old')).toEqual({
      ok: false,
      message: 'same_password',
    });
  });

  it('keeps normal web redirects on the web origin and recovers with the original implicit callback', async () => {
    const { replaceState } = browserAt(
      'https://example.invalid/#access_token=example&refresh_token=example&expires_in=3600&token_type=bearer&type=recovery',
    );
    const { auth, client, emit } = fakeSessionClient();
    const ctrl = createAuthController(client, { native: false });
    const listener = vi.fn();
    ctrl.subscribe(listener);
    emit('INITIAL_SESSION');
    expect(listener).not.toHaveBeenCalled();
    expect(await ctrl.getUser()).toEqual(expect.objectContaining({ id: confirmedUser.id }));
    expect(ctrl.isRecovering(confirmedUser.id)).toBe(true);
    expect(String(replaceState.mock.calls[0]?.[2])).toBe('https://example.invalid/');
    expect(await ctrl.signInWithGoogle()).toEqual({ ok: true });
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: 'https://example.invalid',
        queryParams: { prompt: 'select_account' },
      },
    });
    await ctrl.resetPassword('test@example.invalid');
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('test@example.invalid', {
      redirectTo: 'https://example.invalid',
    });
    expect(webAuthCallback(new URL('https://example.invalid/#/entrar'))).toBeNull();
  });

  describe('the Android account chooser', () => {
    const setup = (googleIdToken: () => Promise<{ idToken: string }>) => {
      const { auth, client } = fakeSessionClient();
      const signInWithIdToken = vi.fn().mockResolvedValue({ data: { session }, error: null });
      Object.assign(auth, { signInWithIdToken });
      const { bridge } = nativeBridge();
      const chooser = vi.fn(googleIdToken);
      const ctrl = createAuthController(client, {
        native: true,
        bridge: { ...bridge, googleIdToken: chooser } as never,
        googleClientId: 'sun-web',
      });
      return { auth, bridge, chooser, ctrl, signInWithIdToken };
    };

    it('signs in with the token of the phone, tied to a one-time code', async () => {
      const { bridge, chooser, ctrl, signInWithIdToken } = setup(async () => ({ idToken: 'tok' }));
      expect(await ctrl.signInWithGoogle()).toEqual({ ok: true });
      const sent = signInWithIdToken.mock.calls[0]?.[0] as { nonce: string };
      expect(sent).toEqual({ provider: 'google', token: 'tok', nonce: expect.any(String) });
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sent.nonce));
      expect(chooser).toHaveBeenCalledWith({
        clientId: 'sun-web',
        nonce: Buffer.from(digest).toString('hex'),
      });
      expect(bridge.openBrowser).not.toHaveBeenCalled();
    });

    it('stays put when the person closes it, and uses the browser when the phone cannot', async () => {
      const closed = setup(() => Promise.reject({ code: 'CANCELED' }));
      expect(await closed.ctrl.signInWithGoogle()).toEqual({ ok: true });
      expect(closed.signInWithIdToken).not.toHaveBeenCalled();
      expect(closed.bridge.openBrowser).not.toHaveBeenCalled();

      const unavailable = setup(() => Promise.reject({ code: 'UNAVAILABLE' }));
      expect(await unavailable.ctrl.signInWithGoogle()).toEqual({ ok: true });
      expect(unavailable.bridge.openBrowser).toHaveBeenCalledTimes(1);
    });

    it('reads a refusal on the browser page as closing it, not as a broken link', () => {
      expect(androidCallback(`${ANDROID_AUTH_REDIRECT}?error=access_denied`)).toEqual({
        canceled: true,
      });
      expect(
        androidCallback(`${ANDROID_AUTH_REDIRECT}?error=access_denied&error_code=otp_expired`),
      ).toEqual({ invalid: true });
    });
  });

  it('goes back quietly when the person closes the Google page without choosing', async () => {
    const { replaceState } = browserAt(
      'https://example.invalid/?error=access_denied&error_description=denied#error=access_denied&error_description=denied',
    );
    const { auth, client } = fakeSessionClient();
    auth.initialize.mockResolvedValue({ error: { message: 'denied' } } as never);
    const ctrl = createAuthController(client, { native: false });
    const onError = vi.fn();
    ctrl.watchCallbacks(onError);
    await ctrl.getUser();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onError).not.toHaveBeenCalled();
    expect(String(replaceState.mock.calls[0]?.[2])).toBe('https://example.invalid/');
    expect(
      webAuthCallback(
        new URL('https://example.invalid/#error=access_denied&error_code=otp_expired'),
      ),
    ).toEqual({ hasError: true, canceled: false, recovery: false });
  });

  it('starts the first steps for an account born with Google, not for one that only linked it', async () => {
    const { auth, client } = fakeSessionClient();
    const ctrl = createAuthController(client);
    const withProvider = (provider: string) => ({
      data: { session: { user: { ...confirmedUser, app_metadata: { provider } } } },
    });
    auth.getSession.mockResolvedValueOnce(withProvider('google') as never);
    expect(await ctrl.getUser()).toEqual(expect.objectContaining({ signupOnboarding: true }));
    auth.getSession.mockResolvedValueOnce(withProvider('email') as never);
    expect(await ctrl.getUser()).not.toHaveProperty('signupOnboarding');
  });

  it('shows an expired web link without treating the existing session as recovery', async () => {
    const { replaceState } = browserAt(
      'https://example.invalid/?error_code=otp_expired&error_description=expired&keep=1#/entrar',
    );
    const { client } = fakeSessionClient();
    const ctrl = createAuthController(client, { native: false });
    const reportError = vi.fn();
    const cleanup = ctrl.watchCallbacks(reportError);
    await ctrl.getUser();
    await vi.waitFor(() => expect(reportError).toHaveBeenCalledOnce());
    expect(ctrl.isRecovering(confirmedUser.id)).toBe(false);
    expect(String(replaceState.mock.calls[0]?.[2])).toBe('https://example.invalid/?keep=1#/entrar');
    cleanup();
  });
});
