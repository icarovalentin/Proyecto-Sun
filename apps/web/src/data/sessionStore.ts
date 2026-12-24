/**
 * Where the Supabase session lives: IndexedDB, written with strict durability.
 *
 * It used to live in localStorage, which Chrome writes to disk a few seconds late. Closing Chrome
 * right after "Cerrar sesión" brought the old session back, and closing it right after someone else
 * signed in could lose the new one (Questão, 24/12). A committed IndexedDB transaction is on disk,
 * so signing in, refreshing the token and signing out are all saved in one place, in order, and the
 * SDK only reports a sign-in or a sign-out as done once its write has been committed.
 *
 * - A write that fails is tried again; if it keeps failing, it throws, so the sign-in or sign-out is
 *   reported as failed and never as done.
 * - Every key carries a generation, saved in the same transaction as the value, that goes up on each
 *   sign-in and sign-out. A tab remembers the generation it last read; a token refresh (any write
 *   outside a sign-in) is only saved if the generation is still that one. A late refresh from this
 *   or another tab therefore cannot bring back a session that was signed out or replaced.
 * - People already signed in keep their session: the first time a key is read, its value is copied
 *   from localStorage once, with a "copied" flag in the same transaction, and localStorage is never
 *   read for that key again, even if the old value shows up there later.
 * - If removing the session fails, it is hidden for the rest of this run, a note asks the next
 *   opening to remove it again, and the sign-out is reported as failed.
 * - If IndexedDB cannot be used, no session is read (an old one is never brought back from
 *   localStorage) and signing in reports an error; the app still works without an account.
 */

export type SessionArea = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class SessionWriteError extends Error {}

const DB_NAME = 'sun-auth';
const STORE = 'kv';
const PENDING_REMOVAL = 'sun:session-removal-pending';
const RETRY_WAITS_MS = [0, 60, 250];
const valueKey = (key: string) => `session:${key}`;
const copiedKey = (key: string) => `copied:${key}`;
const genKey = (key: string) => `gen:${key}`;

let dbPromise: Promise<IDBDatabase | null> | null = null;
/** Keys whose removal failed in this run: they read as empty until the app is opened again. */
const hidden = new Set<string>();
let signingOut = 0;
let signingIn = 0;
/** A removal already failed during the current sign-out: later ones are noted, not reported. */
let removalFailedInSignOut = false;
let fault: ((mode: IDBTransactionMode) => boolean) | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) return resolve(null);
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab upgrading or deleting the database: let it, and open again next time.
        db.onversionchange = () => {
          db.close();
          if (dbPromise === opening) dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  dbPromise = opening;
  // A failed open is tried again on the next call.
  void opening.then((db) => {
    if (!db && dbPromise === opening) dbPromise = null;
  });
  return opening;
}

function transaction(db: IDBDatabase, mode: IDBTransactionMode): IDBTransaction {
  if (mode === 'readwrite') {
    try {
      return db.transaction(STORE, mode, { durability: 'strict' });
    } catch {
      // Browsers without the durability option.
    }
  }
  return db.transaction(STORE, mode);
}

/** Runs `work` in one transaction and resolves with its result once the transaction commits. */
async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  const db = await openDb();
  if (!db) throw new SessionWriteError('indexeddb_unavailable');
  return new Promise<T>((resolve, reject) => {
    let result: T;
    let tx: IDBTransaction;
    try {
      tx = transaction(db, mode);
    } catch (error) {
      // The connection was closed (another tab, or the browser): open it again next time.
      if (dbPromise) dbPromise = null;
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error ?? new SessionWriteError('indexeddb_error'));
    tx.onabort = () => reject(tx.error ?? new SessionWriteError('indexeddb_abort'));
    work(tx.objectStore(STORE), (value) => {
      result = value;
    });
    if (fault?.(mode)) tx.abort();
  });
}

async function withRetries<T>(op: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (const wait of RETRY_WAITS_MS) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      return await op();
    } catch (error) {
      last = error;
    }
  }
  throw last instanceof SessionWriteError ? last : new SessionWriteError(String(last));
}

const asGen = (value: unknown) => (typeof value === 'number' ? value : 0);
const asValue = (value: unknown) => (typeof value === 'string' ? value : null);

/**
 * Runs a sign-out with the session hidden from the SDK and session writes held back, so a late
 * token refresh cannot save it again. Nothing about it is kept on disk.
 */
export async function whileSigningOut<T>(work: () => Promise<T>): Promise<T> {
  if (signingOut === 0) removalFailedInSignOut = false;
  signingOut++;
  try {
    return await work();
  } finally {
    signingOut--;
  }
}

/** Runs a sign-in: its writes start a new generation instead of checking the one last read. */
export async function whileSigningIn<T>(work: () => Promise<T>): Promise<T> {
  signingIn++;
  try {
    return await work();
  } finally {
    signingIn--;
  }
}

/**
 * Storage for the Supabase client; each call is one tab. `legacy` is where sessions were kept
 * before (localStorage) and where the note about a removal to retry is kept; `filter` can refuse
 * values (debug builds only accept their test accounts).
 */
export function durableSessionStorage(
  legacy: () => SessionArea | null | undefined,
  filter: (value: string) => boolean = () => true,
) {
  /** The generation this tab last read or wrote, per key. */
  const seen = new Map<string, number>();
  let pendingTried = false;
  const legacyArea = () => {
    try {
      return legacy() ?? null;
    } catch {
      return null;
    }
  };
  const pendingKeys = (): string[] => {
    try {
      const raw = legacyArea()?.getItem(PENDING_REMOVAL);
      const list: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : [];
    } catch {
      return [];
    }
  };
  const setPending = (keys: string[]) => {
    try {
      if (keys.length) legacyArea()?.setItem(PENDING_REMOVAL, JSON.stringify(keys));
      else legacyArea()?.removeItem(PENDING_REMOVAL);
    } catch {
      // Nowhere to keep the note: the session stays hidden for this run.
    }
  };
  const forgetLegacy = (key: string) => {
    try {
      legacyArea()?.removeItem(key);
    } catch {
      // Nothing to clean up.
    }
  };

  async function removeNow(key: string) {
    const gen = await withRetries(() =>
      run<number>('readwrite', (store, done) => {
        const current = store.get(genKey(key));
        current.onsuccess = () => {
          const next = asGen(current.result) + 1;
          store.delete(valueKey(key));
          store.put(true, copiedKey(key));
          store.put(next, genKey(key));
          done(next);
        };
      }),
    );
    seen.set(key, gen);
    forgetLegacy(key);
  }

  return {
    async getItem(key: string): Promise<string | null> {
      // While this device signs out, the SDK sees no session: it then removes it without sending a
      // second request to the server (the sign-out has already sent one, with the token kept aside).
      if (signingOut > 0 || hidden.has(key)) return null;
      const pending = pendingKeys();
      if (pending.length && !pendingTried) {
        // A sign-out that could not be saved last time: remove what it left, before anything else.
        pendingTried = true;
        for (const k of pending) {
          try {
            await removeNow(k);
            setPending(pendingKeys().filter((other) => other !== k));
          } catch {
            hidden.add(k);
          }
        }
        if (pending.includes(key)) return null;
      }
      try {
        const stored = await run<{ value: string | null; copied: boolean; gen: number }>(
          'readonly',
          (store, done) => {
            const value = store.get(valueKey(key));
            const copied = store.get(copiedKey(key));
            const gen = store.get(genKey(key));
            gen.onsuccess = () =>
              done({
                value: asValue(value.result),
                copied: copied.result === true,
                gen: asGen(gen.result),
              });
          },
        );
        if (stored.copied) {
          seen.set(key, stored.gen);
          return stored.value !== null && filter(stored.value) ? stored.value : null;
        }
        // First read of this key since the update: copy it from localStorage, once.
        let old: string | null = null;
        try {
          old = legacyArea()?.getItem(key) ?? null;
        } catch {
          old = null;
        }
        if (old !== null && !filter(old)) old = null;
        const copied = await withRetries(() =>
          run<{ value: string | null; gen: number }>('readwrite', (store, done) => {
            const flag = store.get(copiedKey(key));
            const current = store.get(valueKey(key));
            const gen = store.get(genKey(key));
            gen.onsuccess = () => {
              if (flag.result === true) {
                // Another tab copied it first: keep what it saved.
                done({ value: asValue(current.result), gen: asGen(gen.result) });
                return;
              }
              if (old !== null) store.put(old, valueKey(key));
              store.put(true, copiedKey(key));
              done({ value: old, gen: asGen(gen.result) });
            };
          }),
        );
        seen.set(key, copied.gen);
        forgetLegacy(key);
        return copied.value !== null && filter(copied.value) ? copied.value : null;
      } catch {
        // IndexedDB cannot be used: no session, and never the old one from localStorage.
        return null;
      }
    },

    async setItem(key: string, value: string): Promise<void> {
      if (signingOut > 0 || !filter(value)) return;
      const startsNew = signingIn > 0 || !seen.has(key);
      const expected = seen.get(key);
      const outcome = await withRetries(() =>
        run<number | 'stale'>('readwrite', (store, done) => {
          const current = store.get(genKey(key));
          current.onsuccess = () => {
            const gen = asGen(current.result);
            if (!startsNew && gen !== expected) {
              // A refresh of a session that was signed out or replaced since it was read.
              done('stale');
              return;
            }
            const next = startsNew ? gen + 1 : gen;
            store.put(value, valueKey(key));
            store.put(true, copiedKey(key));
            store.put(next, genKey(key));
            done(next);
          };
        }),
      );
      if (outcome === 'stale') return;
      seen.set(key, outcome);
      hidden.delete(key);
      if (pendingKeys().includes(key)) setPending(pendingKeys().filter((k) => k !== key));
    },

    async removeItem(key: string): Promise<void> {
      try {
        await removeNow(key);
        hidden.delete(key);
        if (pendingKeys().includes(key)) setPending(pendingKeys().filter((k) => k !== key));
      } catch (error) {
        const report = signingOut > 0 ? !removalFailedInSignOut : !hidden.has(key);
        if (signingOut > 0) removalFailedInSignOut = true;
        hidden.add(key);
        if (!pendingKeys().includes(key)) setPending([...pendingKeys(), key]);
        // The first failure is reported; once hidden and noted, the SDK may finish signing out.
        if (report) throw error;
      }
    },
  };
}

/** For tests: closes the database, as if the app were closed, and forgets this run's state. */
export async function closeSessionStoreForTests(): Promise<void> {
  const db = await dbPromise;
  db?.close();
  dbPromise = null;
  hidden.clear();
  fault = null;
}

/** For tests: makes transactions of a kind abort (true) until set back to null. */
export function failSessionStoreForTests(check: ((mode: IDBTransactionMode) => boolean) | null) {
  fault = check;
}
