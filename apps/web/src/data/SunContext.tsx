import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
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

interface SunContextValue {
  store: SunStore;
  state: SunState;
  auth: SunAuthContext;
}

const SunContext = createContext<SunContextValue | null>(null);

export function SunProvider({
  store: providedStore,
  auth: providedAuth,
  children,
}: {
  store?: SunStore;
  auth?: AuthController;
  children: ReactNode;
}) {
  const store = useMemo(() => providedStore ?? new SunStore(), [providedStore]);
  const authCtrl = useMemo(
    () => providedAuth ?? createAuthController(createBrowserSupabaseClient()),
    [providedAuth],
  );
  const state = useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getSnapshot(),
    () => store.getSnapshot(),
  );

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(authCtrl.configured);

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

  const value = useMemo(() => ({ store, state, auth }), [store, state, auth]);
  return <SunContext.Provider value={value}>{children}</SunContext.Provider>;
}

export function useSun(): SunContextValue {
  const ctx = useContext(SunContext);
  if (!ctx) throw new Error('useSun must be used inside SunProvider');
  return ctx;
}
