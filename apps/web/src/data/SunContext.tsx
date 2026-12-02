import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { SunStore, type SunState } from './store';

interface SunContextValue {
  store: SunStore;
  state: SunState;
}

const SunContext = createContext<SunContextValue | null>(null);

export function SunProvider({
  store: providedStore,
  children,
}: {
  store?: SunStore;
  children: ReactNode;
}) {
  const store = useMemo(() => providedStore ?? new SunStore(), [providedStore]);
  const state = useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getSnapshot(),
    () => store.getSnapshot(),
  );

  useEffect(() => {
    void store.refresh();
  }, [store]);

  const value = useMemo(() => ({ store, state }), [store, state]);
  return <SunContext.Provider value={value}>{children}</SunContext.Provider>;
}

export function useSun(): SunContextValue {
  const ctx = useContext(SunContext);
  if (!ctx) throw new Error('useSun must be used inside SunProvider');
  return ctx;
}
