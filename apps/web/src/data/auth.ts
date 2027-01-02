import { createClient, type AuthChangeEvent, type SupabaseClient } from '@supabase/supabase-js';
import {
  ANDROID_AUTH_REDIRECT,
  GOOGLE_CANCELED,
  GOOGLE_WEB_CLIENT_ID,
  SunAuth,
  androidCallback,
  clearWebAuthCallback,
  isAndroidApp,
  webAuthCallback,
} from './authCallback';
import { createEnvironmentDebugAccountGuard, type DebugAccountGuard } from './debugAccountGuard';
import { durableSessionStorage, type SessionControls } from './sessionStore';

/** The session storage of each browser client, so its controller can mark sign-ins and sign-outs. */
const sessionControlsByClient = new WeakMap<object, SessionControls>();

/** A sign-out that ended this run's session but could not be saved on the device. */
export const SIGN_OUT_NOT_SAVED = 'signout_not_saved';
/** The current password typed to change it is not the account's. */
export const CURRENT_PASSWORD_WRONG = 'current_password_wrong';
/** The server wants the current password, and none was given. */
export const CURRENT_PASSWORD_REQUIRED = 'current_password_required';
/** The new password is the one the account already has. */
export const SAME_PASSWORD = 'same_password';
/** A sign-in that the server accepted but that could not be saved on the device. */
export const SESSION_NOT_SAVED = 'session_not_saved';

export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
  signupOnboarding?: true;
  /** The account only enters with Google: there is no current password to ask for. */
  googleOnly?: true;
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
  /**
   * Changes the password of the open account; the server signs out every other device.
   * `current` is null for an account that only enters with Google.
   */
  changePassword?(current: string | null, password: string): Promise<AuthResult>;
  cancelRecovery(): Promise<AuthResult>;
  /** Whether the server has the Google sign-in turned on; without an answer, false. */
  googleAvailable?(): Promise<boolean>;
  signInWithGoogle(): Promise<AuthResult>;
  signUpWithEmail(email: string, password: string): Promise<AuthResult>;
  signInWithEmail(email: string, password: string): Promise<AuthResult>;
  resetPassword(email: string): Promise<AuthResult>;
  resendConfirmation(email: string): Promise<AuthResult>;
  signOut(): Promise<AuthResult>;
  deleteAccount(): Promise<AuthResult>;
  /** After the account was deleted: removes its session from this device. False if not saved. */
  forgetDeletedAccount?(): Promise<boolean>;
  /** Called whenever removing the session from this device could not be saved. */
  onSignOutNotSaved?(listener: () => void): () => void;
}

function mapSupabaseUser(
  raw: {
    id: string;
    email?: string | null;
    user_metadata?: Record<string, unknown>;
    app_metadata?: Record<string, unknown>;
  } | null,
): AuthUser | null {
  if (!raw) return null;
  const meta = raw.user_metadata ?? {};
  const providers = raw.app_metadata?.providers;
  const nameRaw = meta.full_name ?? meta.name;
  return {
    id: raw.id,
    email: raw.email ?? null,
    name: typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw.trim() : null,
    // `provider` is how the account was first created: an e-mail account that later enters with
    // Google keeps 'email', and one born with Google goes through the same first steps.
    ...(meta.sun_signup_onboarding === 1 || raw.app_metadata?.provider === 'google'
      ? { signupOnboarding: true }
      : {}),
    ...(Array.isArray(providers) && providers.includes('google') && !providers.includes('email')
      ? { googleOnly: true }
      : {}),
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
  // The session is kept in IndexedDB, committed to disk, so signing in and out survives closing
  // Chrome right away (see sessionStore.ts). Debug builds use the same storage and only accept
  // their test accounts.
  const storage = debugGuard.enabled
    ? durableSessionStorage(debugStorageArea, (value) => isAllowedDebugSession(value, debugGuard))
    : durableSessionStorage(() => window.localStorage);
  const detectSessionInUrl = !debugGuard.enabled && !native;
  const client = createClient(cleanUrl, cleanKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storage,
      ...(debugGuard.enabled ? { storageKey: 'sun-debug-auth' } : {}),
      detectSessionInUrl,
      flowType: native ? 'pkce' : 'implicit',
    },
  });
  if (client) sessionControlsByClient.set(client, storage);
  // Coming back from a sign-in link (Google, a recovery link): the SDK saves that session while it
  // starts, and that save is a sign-in.
  if (client?.auth && detectSessionInUrl && webAuthCallback(new URL(window.location.href))) {
    void storage.signingIn(() => client.auth.initialize()).catch(() => undefined);
  }
  return client;
}

/** Asks the Auth server which sign-ins are on, so the Google button never leads to an error page. */
async function fetchGoogleAvailable(
  url = import.meta.env.VITE_SUPABASE_URL as string | undefined,
  anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
): Promise<boolean> {
  const cleanUrl = url?.trim();
  const cleanKey = anonKey?.trim();
  if (!cleanUrl || !cleanKey) return false;
  try {
    const response = await fetch(`${cleanUrl}/auth/v1/settings`, { headers: { apikey: cleanKey } });
    if (!response.ok) return false;
    const settings = (await response.json()) as { external?: { google?: unknown } };
    return settings.external?.google === true;
  } catch {
    return false;
  }
}

/**
 * Checks a password without touching the session of this device: a separate sign-in that is never
 * saved and is closed right away. Returns what the server answered when it refused.
 */
async function checkPasswordOnServer(
  email: string,
  password: string,
  url = import.meta.env.VITE_SUPABASE_URL as string | undefined,
  anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
): Promise<AuthResult> {
  const cleanUrl = url?.trim();
  const cleanKey = anonKey?.trim();
  if (!cleanUrl || !cleanKey) return { ok: false, message: 'not_configured' };
  const probe = createClient(cleanUrl, cleanKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'sun-password-check',
    },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) {
    return {
      ok: false,
      // The code is missing when the browser cannot read the server's version header.
      message:
        error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message)
          ? CURRENT_PASSWORD_WRONG
          : error.message,
    };
  }
  await probe.auth.signOut({ scope: 'local' }).catch(() => undefined);
  return { ok: true };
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
    serverSignOutWaitMs = 5000,
    signInWaitMs = 15000,
    googleClientId = GOOGLE_WEB_CLIENT_ID,
    verifyPassword = checkPasswordOnServer,
    session = client ? (sessionControlsByClient.get(client) ?? null) : null,
  }: {
    native?: boolean;
    bridge?: typeof SunAuth;
    debugGuard?: DebugAccountGuard;
    /** How long "Cerrar sesión" waits for the server before it reports done. */
    serverSignOutWaitMs?: number;
    /**
     * How long signing in waits for the server's answer to a sign-out still on its way. The sign-out
     * ends every session of the account, so a late answer could end a new session of the same one.
     */
    signInWaitMs?: number;
    /** The web OAuth client the phone's account chooser signs in for (Android app). */
    googleClientId?: string;
    /** Checks the current password before changing it. */
    verifyPassword?: (email: string, password: string) => Promise<AuthResult>;
    /** This tab's session storage (sessionStore.ts); found from the client when left out. */
    session?: SessionControls | null;
  } = {},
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

  /**
   * Asks the Auth server who owns the token; any mismatch or failure keeps the account closed.
   * The answer is never reused: a later restore must notice a lost connection or a revoked session.
   */
  async function confirmWithServer(token: string, id: string, email: string): Promise<boolean> {
    if (!client) return false;
    try {
      const { data, error } = await client.auth.getUser(token);
      const owner = data?.user;
      const confirmed =
        !error &&
        !!owner &&
        owner.id === id &&
        owner.email?.trim().toLowerCase() === email.trim().toLowerCase() &&
        !!owner.email_confirmed_at &&
        debugGuard.needsServerCheck(owner);
      if (!confirmed) return false;
      // The session may have ended or changed while the server was answering.
      const current = (await client.auth.getSession()).data.session;
      return current?.access_token === token && current.user.id === id;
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
    return confirmWithServer(token, raw.id, raw.email);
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
      const { error } = await whileSigningIn(() => client.auth.exchangeCodeForSession(code));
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
    if ('canceled' in callback) {
      exchangeQueue = exchangeQueue.then(() => runAck(url));
      return;
    }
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
    // Closing Google's page without choosing an account is not a broken link.
    webCallbackFailed = !webCallback.canceled && (!!error || webCallback.hasError);
    const url = new URL(window.location.href);
    if (webAuthCallback(url))
      window.history.replaceState(window.history.state, '', clearWebAuthCallback(url));
  }

  const finishWeb = () => (webInitialization ??= finishWebCallback());

  const whileSigningIn = <T>(work: () => Promise<T>) =>
    session ? session.signingIn(work) : work();
  const whileSigningOut = <T>(work: () => Promise<T>) =>
    session ? session.signingOut(work) : work();
  const notSavedListeners = new Set<() => void>();

  let serverSignOut: Promise<void> | null = null;

  /** Waits for the server's answer to the last sign-out, but never longer than `ms`. */
  async function waitForServerSignOut(ms: number) {
    const pending = serverSignOut;
    if (!pending) return;
    await Promise.race([pending, new Promise((resolve) => setTimeout(resolve, ms))]);
  }

  /**
   * Ends the session in a way that survives closing the app right away. The access token is kept in
   * memory, the server is asked once to end every session of the account with it, and the session
   * is removed from this device (a committed IndexedDB write, see sessionStore.ts) whether or not
   * the server answers. Without a connection nothing is sent: this device signs out at once and the
   * server session runs out on its own; the token is never kept on disk to revoke it later.
   */
  async function endSession(): Promise<boolean> {
    if (!client) return true;
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token ?? null;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (token && !offline) {
      const request = (async () => {
        await client.auth.admin.signOut(token, 'global');
      })().catch(() => undefined);
      serverSignOut = request;
      void request.then(() => {
        if (serverSignOut === request) serverSignOut = null;
      });
    }
    // Session writes are held back only while this device signs out, not while the server answers:
    // someone signing in meanwhile keeps the new session. The storage hides the session meanwhile,
    // so the SDK removes it without a second request.
    const saved = await removeFromDevice();
    await waitForServerSignOut(serverSignOutWaitMs);
    return saved;
  }

  /**
   * Removes the session from this device. Returns false when the removal could not be saved: the
   * session is then hidden for this run and removed again when the app opens (sessionStore.ts), and
   * the SDK still finishes signing out so the app stops showing the account.
   */
  async function removeFromDevice(): Promise<boolean> {
    if (!client) return true;
    const saved = await whileSigningOut(async () => {
      let saved = true;
      // Each failed removal of one of the SDK's keys stops it; once noted, the next try goes on.
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          await client.auth.signOut({ scope: 'local' });
          return saved;
        } catch {
          saved = false;
        }
      }
      return false;
    });
    if (!saved) for (const listener of [...notSavedListeners]) listener();
    return saved;
  }

  /**
   * Android: signs in with the phone's own account chooser, without leaving the app. Returns null
   * when the phone cannot do it (no Google Play, no account, app key not registered on Google), so
   * the browser takes over.
   */
  async function signInWithPhoneAccount(): Promise<AuthResult | null> {
    if (!client || !googleClientId || !bridge.googleIdToken) return null;
    // Google signs the hash into the token and Supabase checks it against the original, so a token
    // taken from somewhere else is refused.
    const nonce = crypto.randomUUID();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
    const hashed = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    let token: string;
    try {
      token = (await bridge.googleIdToken({ clientId: googleClientId, nonce: hashed })).idToken;
    } catch (err) {
      return (err as { code?: unknown } | null)?.code === GOOGLE_CANCELED ? { ok: true } : null;
    }
    try {
      const { error } = await whileSigningIn(() =>
        client.auth.signInWithIdToken({ provider: 'google', token, nonce }),
      );
      return error ? { ok: false, message: error.message } : { ok: true };
    } catch {
      return { ok: false, message: SESSION_NOT_SAVED };
    }
  }

  const checkedOnServer = new Set<string>();

  /**
   * With a connection, asks the server whether the restored session still exists; when the server
   * says it ended (signed out elsewhere, or the account was deleted), this device signs out too.
   * Without a connection nothing happens, and the session stays as it is.
   */
  async function confirmStillOpen(token: string | undefined) {
    if (!client || !token || checkedOnServer.has(token)) return;
    if (typeof client.auth.getUser !== 'function') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    checkedOnServer.add(token);
    try {
      const { error } = await client.auth.getUser(token);
      const status = (error as { status?: number } | null)?.status;
      if (status === 401 || status === 403) {
        // The SDK may already have dropped it; a newer session (signed in since) stays.
        const current = (await client.auth.getSession()).data.session;
        if (current && current.access_token !== token) return;
        await removeFromDevice();
      }
    } catch {
      // No answer: keep the session; the next opening asks again.
      checkedOnServer.delete(token);
    }
  }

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
      if (user && !debugGuard.enabled) void confirmStillOpen(data.session?.access_token);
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

    async changePassword(current, password) {
      if (!client) return { ok: false, message: 'not_configured' };
      const { data } = await client.auth.getSession();
      const raw = data.session?.user ?? null;
      if (!(await checkSession(data.session))) return blocked();
      if (!raw) return { ok: false, message: 'no_session' };
      if (current !== null) {
        const checked = await verifyPassword(raw.email ?? '', current);
        if (!checked.ok) return checked;
      }
      const { error } = await client.auth.updateUser({
        password,
        ...(current !== null ? { current_password: current } : {}),
      });
      if (!error) return { ok: true };
      if (error.code === 'current_password_mismatch')
        return { ok: false, message: CURRENT_PASSWORD_WRONG };
      if (/should be different from the old password/i.test(error.message))
        return { ok: false, message: SAME_PASSWORD };
      if (error.code === SAME_PASSWORD || error.code === CURRENT_PASSWORD_REQUIRED)
        return { ok: false, message: error.code };
      return { ok: false, message: error.message };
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

    async googleAvailable() {
      return client && !debugGuard.enabled ? fetchGoogleAvailable() : false;
    },

    async signInWithGoogle() {
      if (!client) return { ok: false, message: 'not_configured' };
      if (debugGuard.enabled) return blocked();
      await waitForServerSignOut(signInWaitMs);
      if (native) {
        const signedIn = await signInWithPhoneAccount();
        if (signedIn) return signedIn;
      }
      let result;
      try {
        result = await whileSigningIn(() =>
          client.auth.signInWithOAuth({
            provider: 'google',
            options: {
              redirectTo: redirectTo(),
              // Always lets the person choose the account, also on a shared computer.
              queryParams: { prompt: 'select_account' },
              ...(native ? { skipBrowserRedirect: true } : {}),
            },
          }),
        );
      } catch {
        return { ok: false, message: SESSION_NOT_SAVED };
      }
      const { data, error } = result;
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
      await waitForServerSignOut(signInWaitMs);
      let result;
      try {
        result = await whileSigningIn(() =>
          client.auth.signUp({
            email: email.trim(),
            password,
            options: { emailRedirectTo: redirectTo(), data: { sun_signup_onboarding: 1 } },
          }),
        );
      } catch {
        // The server accepted it, but the session could not be saved on this device.
        return { ok: false, message: SESSION_NOT_SAVED };
      }
      const { data, error } = result;
      if (error) return { ok: false, message: error.message };
      if (data.session && !(await checkSession(data.session))) return blocked();
      return { ok: true, needsConfirmation: !data.session };
    },

    async signInWithEmail(email, password) {
      if (!client) return { ok: false, message: 'not_configured' };
      if (!debugGuard.isAllowedEmail(email)) return blocked();
      await waitForServerSignOut(signInWaitMs);
      let result;
      try {
        result = await whileSigningIn(() =>
          client.auth.signInWithPassword({
            email: email.trim(),
            password,
          }),
        );
      } catch {
        // The server accepted it, but the session could not be saved on this device: the sign-in
        // is not reported as done.
        return { ok: false, message: SESSION_NOT_SAVED };
      }
      const { data, error } = result;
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
      const saved = await endSession();
      setRecovery(null);
      return saved ? { ok: true } : { ok: false, message: SIGN_OUT_NOT_SAVED };
    },

    async deleteAccount() {
      if (!client) return { ok: true };
      const { error } = await client.rpc('delete_my_account');
      if (error) return { ok: false, message: error.message };
      // The account is gone either way; a cleanup that was not saved is reported to the listeners.
      await endSession();
      return { ok: true };
    },

    async forgetDeletedAccount() {
      return removeFromDevice();
    },

    onSignOutNotSaved(listener) {
      notSavedListeners.add(listener);
      return () => notSavedListeners.delete(listener);
    },
  };
}
