/**
 * Where the Supabase session lives: IndexedDB, written with strict durability.
 *
 * It used to live in localStorage, which Chrome writes to disk a few seconds late. Closing Chrome
 * right after "Cerrar sesión" brought the old session back, and closing it right after someone else
 * signed in could lose the new one (Questão, 24/12). A committed IndexedDB transaction is on disk,
 * so signing in, refreshing the token and signing out are all saved in one place, in order, and the
 * SDK only reports a sign-in or a sign-out as done once its write has been committed.
 *
 * People already signed in keep their session: the first time a key is read, its value is copied
 * from localStorage once, a "copied" flag is saved with it in the same transaction, and localStorage
 * is never read for that key again, even if the old value shows up there later.
 *
 * If IndexedDB cannot be used, the session is kept in memory for this run only: the app still works,
 * the person signs in again next time, and no old session is brought back from localStorage.
 */

export type SessionArea = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const DB_NAME = 'sun-auth';
const STORE = 'kv';
const valueKey = (key: string) => `session:${key}`;
const copiedKey = (key: string) => `copied:${key}`;

let dbPromise: Promise<IDBDatabase | null> | null = null;
/** Session values kept for this run when IndexedDB cannot be used. */
const memory = new Map<string, string>();

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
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
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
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
function run<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let result: T;
    const tx = transaction(db, mode);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb_error'));
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb_abort'));
    work(tx.objectStore(STORE), (value) => {
      result = value;
    });
  });
}

function readPair(db: IDBDatabase, key: string) {
  return run<{ value: string | null; copied: boolean }>(db, 'readonly', (store, done) => {
    const value = store.get(valueKey(key));
    const copied = store.get(copiedKey(key));
    copied.onsuccess = () =>
      done({
        value: typeof value.result === 'string' ? value.result : null,
        copied: copied.result === true,
      });
  });
}

let signingOut = 0;

/**
 * Runs a sign-out with the session hidden from the SDK and session writes held back, so a late
 * token refresh cannot save it again. Nothing about it is kept on disk.
 */
export async function whileSigningOut<T>(work: () => Promise<T>): Promise<T> {
  signingOut++;
  try {
    return await work();
  } finally {
    signingOut--;
  }
}

/**
 * Storage for the Supabase client. `legacy` is where sessions were kept before (localStorage);
 * `filter` can refuse values (it must accept everything in production).
 */
export function durableSessionStorage(
  legacy: () => SessionArea | null | undefined,
  filter: (value: string) => boolean = () => true,
) {
  const legacyArea = () => {
    try {
      return legacy() ?? null;
    } catch {
      return null;
    }
  };
  return {
    async getItem(key: string): Promise<string | null> {
      // While this device signs out, the SDK sees no session: it then removes it without sending a
      // second request to the server (the sign-out has already sent one, with the token kept aside).
      if (signingOut > 0) return null;
      const db = await openDb();
      if (!db) return memory.get(key) ?? null;
      try {
        const stored = await readPair(db, key);
        if (stored.copied)
          return stored.value !== null && filter(stored.value) ? stored.value : null;
        // First read of this key since the update: copy it from localStorage, once.
        let old: string | null = null;
        try {
          old = legacyArea()?.getItem(key) ?? null;
        } catch {
          old = null;
        }
        const value = await run<string | null>(db, 'readwrite', (store, done) => {
          const flag = store.get(copiedKey(key));
          flag.onsuccess = () => {
            if (flag.result === true) {
              // Another tab copied it first: keep what it saved.
              const current = store.get(valueKey(key));
              current.onsuccess = () =>
                done(typeof current.result === 'string' ? current.result : null);
              return;
            }
            if (old !== null && filter(old)) store.put(old, valueKey(key));
            store.put(true, copiedKey(key));
            done(old !== null && filter(old) ? old : null);
          };
        });
        try {
          legacyArea()?.removeItem(key);
        } catch {
          // Nothing to clean up.
        }
        return value;
      } catch {
        return memory.get(key) ?? null;
      }
    },

    async setItem(key: string, value: string): Promise<void> {
      if (signingOut > 0 || !filter(value)) return;
      const db = await openDb();
      if (db) {
        try {
          await run<void>(db, 'readwrite', (store, done) => {
            store.put(value, valueKey(key));
            store.put(true, copiedKey(key));
            done(undefined);
          });
          memory.delete(key);
          return;
        } catch {
          // Fall through: keep it for this run.
        }
      }
      memory.set(key, value);
    },

    async removeItem(key: string): Promise<void> {
      memory.delete(key);
      const db = await openDb();
      if (db) {
        try {
          await run<void>(db, 'readwrite', (store, done) => {
            store.delete(valueKey(key));
            store.put(true, copiedKey(key));
            done(undefined);
          });
        } catch {
          // Nothing saved to remove.
        }
      }
      try {
        legacyArea()?.removeItem(key);
      } catch {
        // Nothing to clean up.
      }
    },
  };
}

/** For tests: closes the database, as if the app were closed, and forgets the run's memory. */
export async function closeSessionStoreForTests(): Promise<void> {
  const db = await dbPromise;
  db?.close();
  dbPromise = null;
  memory.clear();
}
