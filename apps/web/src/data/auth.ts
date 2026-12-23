import { createClient, type AuthChangeEvent, type SupabaseClient } from '@supabase/supabase-js';
import {
  ANDROID_AUTH_REDIRECT,
  SunAuth,
  androidCallback,
  clearWebAuthCallback,
  isAndroidApp,
  webAuthCallback,
} from './authCallback';
import { createEnvironmentDebugAccountGuard, type DebugAccountGuard } from './debugAccountGuard';

export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
  signupOnboarding?: true;
}

export type AuthResult = { ok: true; needsConfirmation?: boolean } | { ok: false; message: string };

export interface AuthController {
  readonly configured: boolean;
  readonly client: SupabaseClient | null;
  getUser(): Promise<AuthUser | null>;
  subscribe(listener: (user: AuthUser | null, event: AuthChangeEvent) => void): () => void;
  watchCallbacks(onError: () => void): () => void;
  isRecovering(userId: string): boolean;
  updatePassword(password: string): Promise<AuthResult>;
  cancelRecovery(): Promise<AuthResult>;
  signInWithGoogle(): Promise<AuthResult>;
  signUpWithEmail(email: string, password: string): Promise<AuthResult>;
  signInWithEmail(email: string, password: string): Promise<AuthResult>;
  resetPassword(email: string): Promise<AuthResult>;
  resendConfirmation(email: string): Promise<AuthResult>;
  signOut(): Promise<AuthResult>;
  deleteAccount(): Promise<AuthResult>;
}

function mapSupabaseUser(
  raw: { id: string; email?: string | null; user_metadata?: Record<string, unknown> } | null,
): AuthUser | null {
  if (!raw) return null;
  const meta = raw.user_metadata ?? {};
  const nameRaw = meta.full_name ?? meta.name;
  return {
    id: raw.id,
    email: raw.email ?? null,
    name: typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw.trim() : null,
    ...(meta.sun_signup_onboarding === 1 ? { signupOnboarding: true } : {}),
  };
}

function debugStorageArea(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isAllowedDebugSession(value: string, debugGuard: DebugAccountGuard): boolean {
  try {
    const parsed = JSON.parse(value) as {
      access_token?: unknown;
      user?: { id?: string; email?: string | null };
    };
    const raw = parsed.user;
    if (!raw?.id) return false;
    const identity = { id: raw.id, email: raw.email };
    if (debugGuard.isAllowed(identity)) return true;
    // Keeping the token is not access: the controller confirms it with the server before use.
    return (
      debugGuard.needsServerCheck(identity) &&
      typeof parsed.access_token === 'string' &&
      parsed.access_token !== ''
    );
  } catch {
    return false;
  }
}

/**
 * Creates a browser Supabase client when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured.
 * Returns null in offline builds and unit tests so the app never fails without env vars.
 */
export function createBrowserSupabaseClient(
  url = import.meta.env.VITE_SUPABASE_URL as string | undefined,
  anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  const cleanUrl = url?.trim();
  const cleanKey = anonKey?.trim();
  if (!cleanUrl || !cleanKey) return null;
  const native = isAndroidApp();
  const debugGuard = createEnvironmentDebugAccountGuard();
  return createClient(cleanUrl, cleanKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      ...(debugGuard.enabled
        ? {
            storageKey: 'sun-debug-auth',
            storage: {
              getItem: async (key: string) => {
                try {
                  const value = debugStorageArea()?.getItem(key);
                  if (!value) return null;
                  return isAllowedDebugSession(value, debugGuard) ? value : null;
                } catch {
                  return null;
                }
              },
              setItem: async (key: string, value: string) => {
                if (!isAllowedDebugSession(value, debugGuard)) return;
                try {
                  debugStorageArea()?.setItem(key, value);
                } catch {
                  // Storage full or unavailable: the session simply is not persisted.
                }
              },
              removeItem: async (key: string) => {
                try {
                  debugStorageArea()?.removeItem(key);
                } catch {
                  // Storage unavailable: nothing to remove.
                }
              },
            },
          }
        : {}),
      detectSessionInUrl: !debugGuard.enabled && !native,
      flowType: native ? 'pkce' : 'implicit',
    },
  });
}

/**
 * Wraps Supabase Auth + self-service account deletion RPC behind a uniform interface.
 */
export function createAuthController(
  client: SupabaseClient | null,
  {
    native = isAndroidApp(),
    bridge = SunAuth,
    debugGuard = createEnvironmentDebugAccountGuard(),
  }: { native?: boolean; bridge?: typeof SunAuth; debugGuard?: DebugAccountGuard } = {},
): AuthController {
  const webCallback =
    !debugGuard.enabled && !native && typeof window !== 'undefined'
      ? webAuthCallback(new URL(window.location.href))
      : null;
  let webCallbackPending = !!webCallback;
  let webCallbackFailed = false;
  let recoveryInMemory: string | null = null;
  const recoveryKey = 'sun:password-recovery-user';
  const redirectTo = () =>
    native ? ANDROID_AUTH_REDIRECT : typeof window !== 'undefined' ? window.location.origin : '';
  const attemptedCodes = new Set<string>();
  const failedAckUrls = new Set<string>();
  const ackedUrls = new Set<string>();
  let exchangeQueue: Promise<void> = Promise.resolve();
  let currentOnError: (() => void) | null = null;
  let activeWatcherToken = 0;
  let watcherSeq = 0;
  let rejectedCallback = false;
  let webInitialization: Promise<void> | undefined;

  const blocked = (): AuthResult => ({ ok: false, message: 'debug_identity_blocked' });
  type SessionLike = {
    access_token?: string;
    user: { id: string; email?: string | null };
  } | null;
  let serverCheck: { key: string; result: Promise<boolean> } | null = null;

  /** Asks the Auth server who owns the token; any mismatch or failure keeps the account closed. */
  async function confirmWithServer(token: string, id: string, email: string): Promise<boolean> {
    if (!client) return false;
    try {
      const { data, error } = await client.auth.getUser(token);
      const owner = data?.user;
      return (
        !error &&
        !!owner &&
        owner.id === id &&
        owner.email?.trim().toLowerCase() === email.trim().toLowerCase() &&
        !!owner.email_confirmed_at &&
        debugGuard.needsServerCheck(owner)
      );
    } catch {
      return false;
    }
  }

  /** Answers now for the pinned pair; additional test accounts wait for the server. */
  function checkSession(session: SessionLike): boolean | Promise<boolean> {
    const raw = session?.user ?? null;
    if (debugGuard.isAllowed(raw)) return true;
    const token = session?.access_token;
    if (!raw?.email || !token || !debugGuard.needsServerCheck(raw)) return false;
    const key = JSON.stringify([token, raw.id, raw.email]);
    if (serverCheck?.key === key) return serverCheck.result;
    const current = { key, result: confirmWithServer(token, raw.id, raw.email) };
    serverCheck = current;
    void current.result.then((ok) => {
      if (!ok && serverCheck === current) serverCheck = null;
    });
    return current.result;
  }

  function rememberBounded(set: Set<string>, value: string, max = 64) {
    if (set.has(value)) return;
    if (set.size >= max) {
      const oldest = set.values().next().value;
      if (oldest) set.delete(oldest);
    }
    set.add(value);
  }

  async function runAck(url: string) {
    if (ackedUrls.has(url)) return;
    try {
      const next = await bridge.ackCallback?.({ url });
      rememberBounded(ackedUrls, url);
      failedAckUrls.delete(url);
      if (activeWatcherToken !== 0 && next?.url) enqueueCallback(next.url);
    } catch {
      rememberBounded(failedAckUrls, url);
    }
  }

  async function processCallbackUrl(url: string, code: string) {
    if (!client) return;
    if (attemptedCodes.has(code)) {
      await runAck(url);
      return;
    }
    rememberBounded(attemptedCodes, code, 16);
    try {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) currentOnError?.();
    } catch {
      currentOnError?.();
    }
    await runAck(url);
  }

  function enqueueCallback(url?: string) {
    if (activeWatcherToken === 0 || !url || ackedUrls.has(url)) return;
    const callback = androidCallback(url);
    if (!callback) return;
    if ('invalid' in callback) {
      if (!rejectedCallback) currentOnError?.();
      rejectedCallback = true;
      exchangeQueue = exchangeQueue.then(() => runAck(url));
      return;
    }
    rejectedCallback = false;
    if (failedAckUrls.has(url)) {
      exchangeQueue = exchangeQueue.then(() => runAck(url));
      return;
    }
    exchangeQueue = exchangeQueue.then(() => processCallbackUrl(url, callback.code));
  }

  function setRecovery(userId: string | null) {
    recoveryInMemory = userId;
    try {
      if (userId) window.localStorage.setItem(recoveryKey, userId);
      else window.localStorage.removeItem(recoveryKey);
    } catch {
      // Session recovery still works without persistent storage while the app is open.
    }
  }

  function isRecovering(userId: string) {
    try {
      return recoveryInMemory === userId || window.localStorage.getItem(recoveryKey) === userId;
    } catch {
      return recoveryInMemory === userId;
    }
  }

  async function finishWebCallback() {
    if (!client || !webCallback) return;
    const { error } = await client.auth.initialize();
    webCallbackFailed = !!error || webCallback.hasError;
    const url = new URL(window.location.href);
    if (webAuthCallback(url))
      window.history.replaceState(window.history.state, '', clearWebAuthCallback(url));
  }

  const finishWeb = () => (webInitialization ??= finishWebCallback());

  return {
    configured: client !== null,
    client,

    async getUser() {
      if (!client) return null;
      await finishWeb();
      const { data } = await client.auth.getSession();
      const raw = data.session?.user ?? null;
      if (!(await checkSession(data.session))) {
        return null;
      }
      const user = mapSupabaseUser(raw);
      if (webCallbackPending && webCallback?.recovery && !webCallbackFailed && user) {
        setRecovery(user.id);
      }
      webCallbackPending = false;
      return user;
    },

    subscribe(listener) {
      if (!client) return () => {};
      let latest = 0;
      let visibleId: string | null = null;
      const deliver = (event: AuthChangeEvent, raw: Parameters<typeof mapSupabaseUser>[0]) => {
        const user = mapSupabaseUser(raw);
        visibleId = user?.id ?? null;
        if (event === 'PASSWORD_RECOVERY' && user) {
          setRecovery(user.id);
          webCallbackPending = false;
        }
        if (event === 'SIGNED_OUT') setRecovery(null);
        if (webCallbackPending && webCallback?.recovery && event !== 'PASSWORD_RECOVERY') return;
        listener(user, event);
      };
      const reject = (event: AuthChangeEvent) => {
        visibleId = null;
        listener(null, event);
      };
      const { data } = client.auth.onAuthStateChange((event, session) => {
        const turn = ++latest;
        const raw = session?.user ?? null;
        const allowed = checkSession(session);
        if (allowed === true) {
          deliver(event, raw);
        } else if (allowed === false) {
          reject(event);
        } else {
          // Another account must not stay open while this one is being confirmed.
          if (visibleId !== null && visibleId !== raw?.id) reject(event);
          // Not awaited here: the SDK holds its session lock while this callback runs.
          void allowed.then((ok) => {
            if (turn !== latest) return;
            if (ok) deliver(event, raw);
            else reject(event);
          });
        }
      });
      return () => {
        latest++;
        data.subscription.unsubscribe();
      };
    },

    watchCallbacks(onError) {
      if (!client) return () => {};
      if (debugGuard.enabled) return () => {};
      let active = true;
      if (!native) {
        void finishWeb()
          .then(() => {
            if (active && webCallbackFailed) onError();
          })
          .catch(() => {
            if (active) onError();
          });
        return () => {
          active = false;
        };
      }
      const token = ++watcherSeq;
      activeWatcherToken = token;
      currentOnError = onError;
      const handle = bridge.addListener('callback', (event) => {
        if (active) enqueueCallback(event.url);
      });
      void handle
        .then(() =>
          active
            ? bridge.getCallback().then((event) => {
                if (active) enqueueCallback(event.url);
              })
            : undefined,
        )
        .catch(() => {
          if (active) onError();
        });
      return () => {
        active = false;
        if (activeWatcherToken === token) {
          activeWatcherToken = 0;
          currentOnError = null;
        }
        void handle.then((listener) => listener.remove()).catch(() => {});
      };
    },

    isRecovering,

    async updatePassword(password) {
      if (!client) return { ok: false, message: 'not_configured' };
      const { data } = await client.auth.getSession();
      const raw = data.session?.user ?? null;
      if (!(await checkSession(data.session))) return blocked();
      if (!raw || !isRecovering(raw.id)) return { ok: false, message: 'recovery_session' };
      const { error } = await client.auth.updateUser({ password });
      if (error) return { ok: false, message: error.message };
      setRecovery(null);
      return { ok: true };
    },

    async cancelRecovery() {
      if (!client) return { ok: true };
      if (debugGuard.enabled) {
        const { data } = await client.auth.getSession();
        if (!(await checkSession(data.session))) return blocked();
      }
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) return { ok: false, message: error.message };
      setRecovery(null);
      return { ok: true };
    },

    async signInWithGoogle() {
      if (!client) return { ok: false, message: 'not_configured' };
      if (debugGuard.enabled) return blocked();
      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: native
          ? { redirectTo: redirectTo(), skipBrowserRedirect: true }
          : { redirectTo: redirectTo() },
      });
      if (error) return { ok: false, message: error.message };
      if (native) {
        if (!data.url) return { ok: false, message: 'external_browser' };
        try {
          await bridge.openBrowser({ url: data.url });
        } catch {
          return { ok: false, message: 'external_browser' };
        }
      }
      return { ok: true };
    },

    async signUpWithEmail(email, password) {
      if (!client) return { ok: false, message: 'not_configured' };
      if (!debugGuard.isAllowedEmail(email)) return blocked();
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: redirectTo(), data: { sun_signup_onboarding: 1 } },
      });
      if (error) return { ok: false, message: error.message };
      if (data.session && !(await checkSession(data.session))) return blocked();
      return { ok: true, needsConfirmation: !data.session };
    },

    async signInWithEmail(email, password) {
      if (!client) return { ok: false, message: 'not_configured' };
      if (!debugGuard.isAllowedEmail(email)) return blocked();
      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) return { ok: false, message: error.message };
      if (!debugGuard.enabled) return { ok: true };
      const responseUser = data?.user ?? null;
      const responseSessionUser = data?.session?.user ?? null;
      return responseSessionUser &&
        responseUser &&
        responseUser.id === responseSessionUser.id &&
        responseUser.email === responseSessionUser.email &&
        (await checkSession(data.session))
        ? { ok: true }
        : blocked();
    },

    async resetPassword(email) {
      if (!client) return { ok: false, message: 'not_configured' };
      if (!debugGuard.isAllowedEmail(email)) return blocked();
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: redirectTo(),
      });
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    async resendConfirmation(email) {
      if (!client) return { ok: false, message: 'not_configured' };
      if (!debugGuard.isAllowedEmail(email)) return blocked();
      const { error } = await client.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: redirectTo() },
      });
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    async signOut() {
      if (!client) return { ok: true };
      const { error } = await client.auth.signOut();
      if (!error) setRecovery(null);
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    async deleteAccount() {
      if (!client) return { ok: true };
      const { error } = await client.rpc('delete_my_account');
      if (error) return { ok: false, message: error.message };
      await client.auth.signOut();
      return { ok: true };
    },
  };
}
