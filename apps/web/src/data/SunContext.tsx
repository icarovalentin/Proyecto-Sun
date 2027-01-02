import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { SupabaseRemote, type RemoteStore } from '@sun/data';
import {
  createAuthController,
  createBrowserSupabaseClient,
  SIGN_OUT_NOT_SAVED,
  type AuthController,
  type AuthResult,
  type AuthUser,
} from './auth';
import { eraseAccount, initializeAccountStore, openAccountStore } from './accountStorage';
import type { SunStore, SunState } from './store';

export interface SunAuthContext {
  configured: boolean;
  loading: boolean;
  user: AuthUser | null;
  recovering: boolean;
  callbackError: boolean;
  dismissCallbackError: () => void;
  /** The last sign-out ended the session here but could not be saved; it is retried on opening. */
  signOutNotSaved?: boolean;
  dismissSignOutNotSaved?: () => void;
  updatePassword: (password: string) => Promise<AuthResult>;
  changePassword: (current: string | null, password: string) => Promise<AuthResult>;
  cancelRecovery: () => Promise<AuthResult>;
  client: AuthController['client'];
  /** The server has the Google sign-in turned on, so its button can show. */
  googleAvailable: boolean;
  signInWithGoogle: () => Promise<AuthResult>;
  signUpWithEmail: (email: string, password: string) => Promise<AuthResult>;
  signInWithEmail: (email: string, password: string) => Promise<AuthResult>;
  resetPassword: (email: string) => Promise<AuthResult>;
  resendConfirmation: (email: string) => Promise<AuthResult>;
  refreshUser: () => Promise<AuthUser | null>;
  signOut: () => Promise<AuthResult>;
  deleteAccount: () => Promise<AuthResult>;
}

export interface SunSyncContext {
  status: 'idle' | 'syncing' | 'synced' | 'error';
  error: string | null;
  lastAttempt: string | null;
  syncNow: () => Promise<void>;
  dismissError: () => void;
}

interface SunContextValue {
  store: SunStore;
  state: SunState;
  auth: SunAuthContext;
  sync: SunSyncContext;
}

const SunContext = createContext<SunContextValue | null>(null);

interface SyncState {
  store: SunStore;
  status: SunSyncContext['status'];
  error: string | null;
  lastAttempt: string | null;
}

/**
 * Waits between automatic retries after a failed sync. The Android WebView does not always fire
 * `online` when the connection comes back, so a failed sync retries by itself as well.
 */
export const SYNC_RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 30_000, 60_000] as const;

function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function SunProvider({
  store: providedStore,
  auth: providedAuth,
  remote: providedRemote,
  retryDelaysMs = SYNC_RETRY_DELAYS_MS,
  children,
}: {
  store?: SunStore;
  auth?: AuthController;
  remote?: RemoteStore | null;
  /** Test seam: waits between automatic retries after a failed sync. */
  retryDelaysMs?: readonly number[];
  children: ReactNode;
}) {
  const authCtrl = useMemo(
    () => providedAuth ?? createAuthController(createBrowserSupabaseClient()),
    [providedAuth],
  );
  const [sessionUser, setUser] = useState<AuthUser | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [callbackError, setCallbackError] = useState(false);
  const [signOutNotSaved, setSignOutNotSaved] = useState(false);
  const user = recovering ? null : sessionUser;
  const accountId = user?.id ?? null;
  const activeUser = useRef<string | null>(null);
  const sessionRevision = useRef(0);
  const activeRecovery = useRef(false);
  const deletedAccounts = useRef(new Set<string>());
  const deletionsInFlight = useRef(new Map<string, Promise<AuthResult>>());
  const store = useMemo(
    () => providedStore ?? openAccountStore(accountId),
    [providedStore, accountId],
  );
  const remote = useMemo(
    () =>
      providedRemote !== undefined
        ? providedRemote
        : authCtrl.client && accountId
          ? new SupabaseRemote(authCtrl.client, accountId)
          : null,
    [providedRemote, authCtrl.client, accountId],
  );

  const state = useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getSnapshot(),
    () => store.getSnapshot(),
  );

  const [authLoading, setAuthLoading] = useState<boolean>(authCtrl.configured);
  const [syncState, setSyncState] = useState<SyncState | null>(null);
  const syncInFlight = useRef(new Map<SunStore, Promise<void>>());
  const initialBootSynced = useRef<SunStore | null>(null);
  const mounted = useRef(true);

  const applyUser = useCallback(
    (next: AuthUser | null) => {
      const visibleUser = next && !deletedAccounts.current.has(next.id) ? next : null;
      const recovery = !!visibleUser && authCtrl.isRecovering(visibleUser.id);
      sessionRevision.current++;
      activeUser.current = visibleUser?.id ?? null;
      activeRecovery.current = recovery;
      setRecovering(recovery);
      setUser(visibleUser);
      return recovery ? null : visibleUser;
    },
    [authCtrl],
  );

  const hideDeletedAccount = useCallback(
    (id: string) => {
      deletedAccounts.current.add(id);
      if (activeUser.current === id) applyUser(null);
    },
    [applyUser],
  );

  useEffect(() => {
    let active = true;
    mounted.current = true;
    void (async () => {
      const ready = await initializeAccountStore(store);
      if (!active || typeof window === 'undefined') return;
      if (!ready && store.db.accountId) hideDeletedAccount(store.db.accountId);
    })().catch((error: unknown) => {
      if (active && typeof window !== 'undefined') {
        setSyncState({
          store,
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
          lastAttempt: nowHHMM(),
        });
      }
    });
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      const w = window as unknown as Record<string, unknown>;
      w.__sunStore = store;
      w.__sunSeed = async () => (await import('../dev/seed')).seedReference(store);
    }
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [store, hideDeletedAccount]);

  useEffect(() => {
    let active = true;
    let sessionChanged = false;
    const applySession = (u: AuthUser | null) => {
      if (!active || typeof window === 'undefined') return;
      applyUser(u);
      setAuthLoading(false);
    };
    const unsub = authCtrl.subscribe((u, event) => {
      if (event !== 'INITIAL_SESSION') sessionChanged = true;
      if (active && (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY'))
        setCallbackError(false);
      applySession(u);
    });
    const stopCallbacks = authCtrl.watchCallbacks(() => setCallbackError(true));
    // Signing out, deleting the account or a session that ended on the server, when removing it
    // from this device could not be saved: the notice tells the person.
    const stopNotSaved = authCtrl.onSignOutNotSaved?.(() => {
      if (active) setSignOutNotSaved(true);
    });
    void authCtrl.getUser().then(
      (u) => {
        if (!sessionChanged) applySession(u);
      },
      () => {
        if (!sessionChanged) applySession(null);
      },
    );
    return () => {
      active = false;
      stopCallbacks();
      stopNotSaved?.();
      unsub();
    };
  }, [authCtrl, applyUser]);

  useEffect(() => {
    if (!state.ready || !state.profile || !user || deletionsInFlight.current.has(user.id)) return;
    void (async () => {
      if (user.name && !state.profile?.displayName)
        await store.saveProfile({ displayName: user.name });
      if (
        user.email &&
        !state.prefs.email &&
        activeUser.current === user.id &&
        !deletionsInFlight.current.has(user.id)
      ) {
        await store.savePrefs({ email: user.email });
      }
    })().catch(() => {
      // Profile defaults will be retried when a new session opens.
    });
  }, [state.ready, state.prefs.email, state.profile, user, store]);

  const syncNow = useCallback(async () => {
    if (
      !remote ||
      !accountId ||
      activeUser.current !== accountId ||
      activeRecovery.current ||
      deletionsInFlight.current.has(accountId)
    )
      return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const existing = syncInFlight.current.get(store);
    if (existing) return existing;

    const run = (async () => {
      const lastAttempt = nowHHMM();
      const update = (status: SyncState['status'], error: string | null = null) => {
        if (mounted.current && activeUser.current === accountId && !activeRecovery.current) {
          setSyncState({ store, status, error, lastAttempt });
        }
      };
      update('syncing');
      try {
        await store.syncWithRemote(remote);
        update('synced');
      } catch (error) {
        update('error', error instanceof Error ? error.message : String(error));
      } finally {
        syncInFlight.current.delete(store);
      }
    })();

    syncInFlight.current.set(store, run);
    return run;
  }, [remote, accountId, store]);

  const deleteAccount = useCallback(async (): Promise<AuthResult> => {
    if (!accountId) {
      try {
        await store.wipeLocalData();
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    }
    const client = authCtrl.client;
    if (!client || store.db.accountId !== accountId)
      return { ok: false, message: 'account_session_changed' };
    const previous = deletionsInFlight.current.get(accountId);
    if (previous) return previous;
    const deletion = (async () => {
      await syncInFlight.current.get(store);
      const result = await eraseAccount(store, client);
      if (result.ok) {
        hideDeletedAccount(accountId);
        // The account no longer exists: take its session off this device too.
        await authCtrl.forgetDeletedAccount?.();
      }
      return result;
    })();
    deletionsInFlight.current.set(accountId, deletion);
    try {
      return await deletion;
    } finally {
      deletionsInFlight.current.delete(accountId);
    }
  }, [accountId, authCtrl, hideDeletedAccount, store]);

  // Initial sync on open / sign-in
  useEffect(() => {
    if (!user) {
      initialBootSynced.current = null;
      return;
    }
    if (!state.ready || !remote || initialBootSynced.current === store) return;
    initialBootSynced.current = store;
    void syncNow();
  }, [state.ready, user, remote, store, syncNow]);

  // Sync when connection comes back
  useEffect(() => {
    if (typeof window === 'undefined' || !user || !remote) return;
    const onOnline = () => {
      void syncNow();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [user, remote, syncNow]);

  // Sync again when the app comes back to the front (reopened from the background).
  useEffect(() => {
    if (typeof document === 'undefined' || !user || !remote) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncNow();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [user, remote, syncNow]);

  // Retry by itself after a failed sync, waiting a little longer each time.
  const failedRetries = useRef(0);
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    if (!syncState || syncState.store !== store) return;
    if (syncState.status === 'synced') {
      failedRetries.current = 0;
      return;
    }
    if (syncState.status !== 'error' || !user || !remote || !retryDelaysMs.length) return;
    const delay = retryDelaysMs[Math.min(failedRetries.current, retryDelaysMs.length - 1)];
    const id = window.setTimeout(() => {
      failedRetries.current++;
      // Still offline: wait again instead of giving up until an `online` event that may not come.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setRetryTick((tick) => tick + 1);
        return;
      }
      void syncNow();
    }, delay);
    return () => window.clearTimeout(id);
  }, [syncState, store, user, remote, retryDelaysMs, retryTick, syncNow]);

  // Debounced sync after local mutations queued in outbox
  useEffect(() => {
    // Changes the server refused stay queued; on their own they must not sync in a loop.
    if (!state.ready || !user || !remote || state.pendingChanges <= state.rejectedChanges) return;
    if (
      syncState?.store === store &&
      (syncState.status === 'syncing' || syncState.status === 'error')
    )
      return;
    const id = window.setTimeout(() => {
      void syncNow();
    }, 1500);
    return () => window.clearTimeout(id);
  }, [
    state.ready,
    state.pendingChanges,
    state.rejectedChanges,
    user,
    remote,
    store,
    syncState,
    syncNow,
  ]);

  // Asked as soon as the app knows nobody is signed in, before the sign-in screen opens, and again
  // when the connection comes back.
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const signedOut = !authLoading && !user;
  useEffect(() => {
    if (!signedOut || googleAvailable) return;
    let active = true;
    const ask = () =>
      void authCtrl.googleAvailable?.().then((available) => {
        if (active && available) setGoogleAvailable(true);
      });
    ask();
    window.addEventListener('online', ask);
    return () => {
      active = false;
      window.removeEventListener('online', ask);
    };
  }, [authCtrl, signedOut, googleAvailable]);

  const auth = useMemo<SunAuthContext>(
    () => ({
      configured: authCtrl.configured,
      loading: authLoading,
      user,
      recovering,
      callbackError,
      dismissCallbackError: () => setCallbackError(false),
      signOutNotSaved,
      dismissSignOutNotSaved: () => setSignOutNotSaved(false),
      updatePassword: async (value) => {
        const res = await authCtrl.updatePassword(value);
        if (res.ok) {
          activeRecovery.current = false;
          setRecovering(false);
        }
        return res;
      },
      changePassword: async (current, value) =>
        (await authCtrl.changePassword?.(current, value)) ?? {
          ok: false,
          message: 'not_configured',
        },
      cancelRecovery: async () => {
        const res = await authCtrl.cancelRecovery();
        if (res.ok) applyUser(null);
        return res;
      },
      client: authCtrl.client,
      googleAvailable,
      signInWithGoogle: () => authCtrl.signInWithGoogle(),
      signUpWithEmail: (email, password) => authCtrl.signUpWithEmail(email, password),
      signInWithEmail: (email, password) => authCtrl.signInWithEmail(email, password),
      resetPassword: (email) => authCtrl.resetPassword(email),
      resendConfirmation: (email) => authCtrl.resendConfirmation(email),
      refreshUser: async () => {
        const revision = sessionRevision.current;
        const refreshed = await authCtrl.getUser();
        return revision === sessionRevision.current ? applyUser(refreshed) : user;
      },
      signOut: async () => {
        const res = await authCtrl.signOut();
        // A sign-out that could not be saved still ends the session in this run: the account's
        // data stops showing, and the removal is tried again when the app opens.
        const notSaved = !res.ok && res.message === SIGN_OUT_NOT_SAVED;
        if (!notSaved) setSignOutNotSaved(false);
        if ((res.ok || notSaved) && activeUser.current === accountId) applyUser(null);
        return res;
      },
      deleteAccount,
    }),
    [
      authCtrl,
      authLoading,
      user,
      recovering,
      callbackError,
      signOutNotSaved,
      accountId,
      applyUser,
      deleteAccount,
      googleAvailable,
    ],
  );

  const sync = useMemo<SunSyncContext>(
    () => ({
      status: syncState?.store === store ? syncState.status : 'idle',
      error: syncState?.store === store ? syncState.error : null,
      lastAttempt: syncState?.store === store ? syncState.lastAttempt : null,
      syncNow,
      dismissError: () =>
        setSyncState((current) =>
          current?.store === store ? { ...current, error: null } : current,
        ),
    }),
    [store, syncState, syncNow],
  );

  const value = useMemo(() => ({ store, state, auth, sync }), [store, state, auth, sync]);
  return <SunContext.Provider value={value}>{children}</SunContext.Provider>;
}

export function useSun(): SunContextValue {
  const ctx = useContext(SunContext);
  if (!ctx) throw new Error('useSun must be used inside SunProvider');
  return ctx;
}
