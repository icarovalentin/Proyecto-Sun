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
  type AuthController,
  type AuthResult,
  type AuthUser,
} from './auth';
import { SunStore, type SunState } from './store';

export interface SunAuthContext {
  configured: boolean;
  loading: boolean;
  user: AuthUser | null;
  client: AuthController['client'];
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

function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function SunProvider({
  store: providedStore,
  auth: providedAuth,
  remote: providedRemote,
  children,
}: {
  store?: SunStore;
  auth?: AuthController;
  remote?: RemoteStore | null;
  children: ReactNode;
}) {
  const store = useMemo(() => providedStore ?? new SunStore(), [providedStore]);
  const authCtrl = useMemo(
    () => providedAuth ?? createAuthController(createBrowserSupabaseClient()),
    [providedAuth],
  );
  const remote = useMemo(
    () =>
      providedRemote !== undefined
        ? providedRemote
        : authCtrl.client
          ? new SupabaseRemote(authCtrl.client)
          : null,
    [providedRemote, authCtrl.client],
  );

  const state = useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getSnapshot(),
    () => store.getSnapshot(),
  );

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(authCtrl.configured);
  const [syncStatus, setSyncStatus] = useState<SunSyncContext['status']>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastAttempt, setLastAttempt] = useState<string | null>(null);
  const syncInFlight = useRef<Promise<void> | null>(null);
  const initialBootSynced = useRef(false);

  useEffect(() => {
    void store.refresh();
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      const w = window as unknown as Record<string, unknown>;
      w.__sunStore = store;
      w.__sunSeed = async () => (await import('../dev/seed')).seedReference(store);
    }
  }, [store]);

  useEffect(() => {
    let active = true;
    void authCtrl.getUser().then((u) => {
      if (!active) return;
      setUser(u);
      setAuthLoading(false);
    });
    const unsub = authCtrl.subscribe((u) => {
      if (!active) return;
      setUser(u);
      setAuthLoading(false);
      if (!u) {
        initialBootSynced.current = false;
        setSyncStatus('idle');
        setSyncError(null);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [authCtrl]);

  useEffect(() => {
    if (!state.ready || !user) return;
    if (user.email && !state.prefs.email) {
      void store.savePrefs({ email: user.email });
    }
    if (user.name && !state.profile?.displayName) {
      void store.saveProfile({ displayName: user.name });
    }
  }, [state.ready, state.prefs.email, state.profile?.displayName, user, store]);

  const syncNow = useCallback(async () => {
    if (!remote || !user) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (syncInFlight.current) return syncInFlight.current;

    const run = (async () => {
      setSyncStatus('syncing');
      setLastAttempt(nowHHMM());
      try {
        await store.syncWithRemote(remote);
        setSyncStatus('synced');
        setSyncError(null);
      } catch (err) {
        setSyncStatus('error');
        setSyncError(err instanceof Error ? err.message : String(err));
      } finally {
        syncInFlight.current = null;
      }
    })();

    syncInFlight.current = run;
    return run;
  }, [remote, user, store]);

  // Initial sync on open / sign-in
  useEffect(() => {
    if (!state.ready || !user || !remote || initialBootSynced.current) return;
    initialBootSynced.current = true;
    void syncNow();
  }, [state.ready, user, remote, syncNow]);

  // Sync when connection comes back
  useEffect(() => {
    if (typeof window === 'undefined' || !user || !remote) return;
    const onOnline = () => {
      void syncNow();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [user, remote, syncNow]);

  // Debounced sync after local mutations queued in outbox
  useEffect(() => {
    if (!state.ready || !user || !remote || state.pendingChanges === 0) return;
    const id = window.setTimeout(() => {
      void syncNow();
    }, 1500);
    return () => window.clearTimeout(id);
  }, [state.ready, state.pendingChanges, user, remote, syncNow]);

  const auth = useMemo<SunAuthContext>(
    () => ({
      configured: authCtrl.configured,
      loading: authLoading,
      user,
      client: authCtrl.client,
      signInWithGoogle: () => authCtrl.signInWithGoogle(),
      signUpWithEmail: (email, password) => authCtrl.signUpWithEmail(email, password),
      signInWithEmail: (email, password) => authCtrl.signInWithEmail(email, password),
      resetPassword: (email) => authCtrl.resetPassword(email),
      resendConfirmation: (email) => authCtrl.resendConfirmation(email),
      refreshUser: async () => {
        const u = await authCtrl.getUser();
        setUser(u);
        return u;
      },
      signOut: async () => {
        const res = await authCtrl.signOut();
        if (res.ok) setUser(null);
        return res;
      },
      deleteAccount: async () => {
        const res = await authCtrl.deleteAccount();
        if (res.ok) setUser(null);
        return res;
      },
    }),
    [authCtrl, authLoading, user],
  );

  const sync = useMemo<SunSyncContext>(
    () => ({
      status: syncStatus,
      error: syncError,
      lastAttempt,
      syncNow,
      dismissError: () => setSyncError(null),
    }),
    [syncStatus, syncError, lastAttempt, syncNow],
  );

  const value = useMemo(() => ({ store, state, auth, sync }), [store, state, auth, sync]);
  return <SunContext.Provider value={value}>{children}</SunContext.Provider>;
}

export function useSun(): SunContextValue {
  const ctx = useContext(SunContext);
  if (!ctx) throw new Error('useSun must be used inside SunProvider');
  return ctx;
}
