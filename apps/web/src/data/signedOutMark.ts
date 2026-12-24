/**
 * "This device signed out": a mark kept in IndexedDB, written before the sign-out is confirmed.
 *
 * The session itself lives in localStorage, which Chrome writes to disk a few seconds late: closing
 * Chrome right after "Cerrar sesión" brought the old session back on reopening (Questão, 24/12,
 * 2 times out of 3). An IndexedDB transaction is on disk when it completes, so the mark survives,
 * and the session storage below ignores (and removes) a session while the mark stands. The next
 * real sign-in saves a session again, and that write takes the mark away.
 */

const DB_NAME = 'sun-auth-state';
const STORE = 'state';
const KEY = 'signedOut';
/** Used where IndexedDB is missing (old browsers, tests without it). */
const FALLBACK_KEY = 'sun:signed-out';

/** What this tab last knew; null until read. */
let known: boolean | null = null;

function fallbackArea(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Runs one write and resolves once it is committed (strict durability where supported). */
async function write(change: (store: IDBObjectStore) => void): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
      } catch {
        tx = db.transaction(STORE, 'readwrite');
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
      change(tx.objectStore(STORE));
    });
  } finally {
    db.close();
  }
}

async function read(): Promise<boolean> {
  const db = await openDb();
  if (!db) return fallbackArea()?.getItem(FALLBACK_KEY) != null;
  try {
    return await new Promise<boolean>((resolve) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result != null);
      request.onerror = () => resolve(false);
    });
  } catch {
    return false;
  } finally {
    db.close();
  }
}

/** Marks this device as signed out; resolves once the mark is on disk (or cannot be kept). */
export async function markSignedOut(userId: string | null): Promise<void> {
  known = true;
  try {
    fallbackArea()?.setItem(FALLBACK_KEY, userId ?? '');
  } catch {
    // The IndexedDB mark below is the one that matters.
  }
  await write((store) => store.put({ userId, at: new Date().toISOString() }, KEY));
}

/** Takes the mark away: a session saved after a real sign-in. */
export async function clearSignedOut(): Promise<void> {
  if (known === false) return;
  known = false;
  try {
    fallbackArea()?.removeItem(FALLBACK_KEY);
  } catch {
    // Nothing to remove.
  }
  await write((store) => store.delete(KEY));
}

export async function isSignedOut(): Promise<boolean> {
  if (known === null) known = await read();
  return known;
}

/** For tests: forget what this tab knew, as if the app had been reopened. */
export function forgetSignedOutCache(): void {
  known = null;
}

type SessionArea = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Session storage for the Supabase client that honours the mark. While a sign-out is running, no
 * session is written (a token refresh then must not bring the session back).
 */
export function markAwareStorage(
  area: () => SessionArea | null | undefined,
  filter: (value: string) => boolean = () => true,
) {
  return {
    async getItem(key: string): Promise<string | null> {
      try {
        const value = area()?.getItem(key) ?? null;
        if (value === null) return null;
        // A PKCE verifier belongs to a sign-in under way, not to the old session.
        if (!key.endsWith('-code-verifier') && (await isSignedOut())) {
          area()?.removeItem(key);
          return null;
        }
        return filter(value) ? value : null;
      } catch {
        return null;
      }
    },
    async setItem(key: string, value: string): Promise<void> {
      if (signingOut > 0 || !filter(value)) return;
      // Only the session itself (not its PKCE verifier or user copy) means a new sign-in.
      if (!key.endsWith('-code-verifier') && !key.endsWith('-user')) await clearSignedOut();
      try {
        area()?.setItem(key, value);
      } catch {
        // Storage full or unavailable: the session simply is not persisted.
      }
    },
    async removeItem(key: string): Promise<void> {
      try {
        area()?.removeItem(key);
      } catch {
        // Storage unavailable: nothing to remove.
      }
    },
  };
}

let signingOut = 0;

/** Runs a sign-out with session writes held back. */
export async function whileSigningOut<T>(run: () => Promise<T>): Promise<T> {
  signingOut++;
  try {
    return await run();
  } finally {
    signingOut--;
  }
}
