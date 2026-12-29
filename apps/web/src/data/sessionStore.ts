/**
 * Where the Supabase session lives: IndexedDB, written with strict durability.
 *
 * It used to live in localStorage, which Chrome writes to disk a few seconds late. Closing Chrome
 * right after "Cerrar sesión" brought the old session back, and closing it right after someone else
 * signed in could lose the new one (Questão, 24/12). A committed IndexedDB transaction is on disk,
 * so signing in, refreshing and signing out are saved in one place, in order, and the SDK only
 * reports a sign-in or a sign-out as done once its write has been committed.
 *
 * The rules, per key:
 * - Every write and removal raises a generation saved in the same transaction. A tab remembers the
 *   generation it last read. A write that is not a sign-in (a token refresh) is saved only if the
 *   tab has read the key and the generation is still that one; otherwise it is dropped.
 * - A sign-in is never guessed: the caller marks it (`signingIn`) on this tab's storage. It waits
 *   for a sign-out in progress on the tab, then saves whatever the generation.
 * - While this tab signs out (`signingOut`) the SDK sees no session and writes are dropped, so the
 *   SDK removes it without a second request and a late refresh cannot save it again.
 * - A write or removal that fails is tried again; if it keeps failing it throws, so the sign-in or
 *   sign-out is reported as failed, never as done.
 * - If removing fails, the session is hidden on this tab and a note is kept in a separate store
 *   with confirmed writes (another IndexedDB database, or Cache Storage, and localStorage last). Every tab refuses refresh
 *   writes while the note stands, and the next read removes the session, unless something newer
 *   was saved since (the note keeps the generation it was written for).
 * - People already signed in keep their session: the first time a key is read, its value is copied
 *   from localStorage once, with a "copied" flag in the same transaction; localStorage is never
 *   read for that key again.
 * - The one-time PKCE verifiers the SDK keeps next to the session (keys ending in `-code-verifier`)
 *   are not a session: asking for a password or confirmation link always saves the new one. Under
 *   the refresh rule a restarted app dropped it, kept the verifier of an older request, and a valid
 *   link was refused as expired (Icaro, 29/12).
 * - If IndexedDB cannot be used, no session is read (never the old one from localStorage) and
 *   signing in fails with a message; the app still works without an account.
 */

export type SessionArea = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class SessionWriteError extends Error {}

/** What the auth controller needs from this tab's session storage. */
export interface SessionControls {
  signingIn<T>(work: () => Promise<T>): Promise<T>;
  signingOut<T>(work: () => Promise<T>): Promise<T>;
}

type Pending = { key: string; gen: number | null };
type Part = 'session' | 'pending';

const SESSION_DB = 'sun-auth';
const PENDING_DB = 'sun-auth-pending';
const STORE = 'kv';
const PENDING_CACHE = 'sun-auth-pending';
const PENDING_URL = '/__sun/session-removal-pending';
const isVerifier = (key: string) => key.endsWith('-code-verifier');
const RETRY_WAITS_MS = [0, 60, 250];
const valueKey = (key: string) => `session:${key}`;
const copiedKey = (key: string) => `copied:${key}`;
const genKey = (key: string) => `gen:${key}`;

const dbs = new Map<string, Promise<IDBDatabase | null>>();
let fault: ((part: Part, mode: IDBTransactionMode) => boolean) | null = null;

function openDb(name: string): Promise<IDBDatabase | null> {
  const existing = dbs.get(name);
  if (existing) return existing;
  const opening = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) return resolve(null);
    try {
      const request = indexedDB.open(name, 1);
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
          if (dbs.get(name) === opening) dbs.delete(name);
        };
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  dbs.set(name, opening);
  // A failed open is tried again on the next call.
  void opening.then((db) => {
    if (!db && dbs.get(name) === opening) dbs.delete(name);
  });
  return opening;
}

/** Runs `work` in one transaction and resolves with its result once the transaction commits. */
async function run<T>(
  part: Part,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  const name = part === 'session' ? SESSION_DB : PENDING_DB;
  const db = await openDb(name);
  if (!db) throw new SessionWriteError('indexeddb_unavailable');
  return new Promise<T>((resolve, reject) => {
    let result: T;
    let tx: IDBTransaction;
    try {
      tx =
        mode === 'readwrite'
          ? db.transaction(STORE, mode, { durability: 'strict' })
          : db.transaction(STORE, mode);
    } catch {
      try {
        // Browsers without the durability option.
        tx = db.transaction(STORE, mode);
      } catch (error) {
        // The connection was closed (another tab, or the browser): open it again next time.
        dbs.delete(name);
        reject(error);
        return;
      }
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error ?? new SessionWriteError('indexeddb_error'));
    tx.onabort = () => reject(tx.error ?? new SessionWriteError('indexeddb_abort'));
    work(tx.objectStore(STORE), (value) => {
      result = value;
    });
    if (fault?.(part, mode)) tx.abort();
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
const asPending = (value: unknown): Pending[] =>
  Array.isArray(value)
    ? value.filter(
        (p): p is Pending =>
          !!p &&
          typeof (p as Pending).key === 'string' &&
          ((p as Pending).gen === null || typeof (p as Pending).gen === 'number'),
      )
    : [];

// The note about a removal to retry: a separate database with confirmed writes, Cache Storage as
// a second place, and localStorage (written late by Chrome, but better than nothing) as a third.
const PENDING_LEGACY_KEY = 'sun:session-removal-pending';

async function readPending(area: SessionArea | null): Promise<Pending[]> {
  const found: Pending[] = [];
  try {
    found.push(
      ...(await run<Pending[]>('pending', 'readonly', (store, done) => {
        const list = store.get('keys');
        list.onsuccess = () => done(asPending(list.result));
      })),
    );
  } catch {
    // Read the other place.
  }
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(PENDING_CACHE);
      const response = await cache.match(PENDING_URL);
      if (response) found.push(...asPending(await response.json()));
    }
  } catch {
    // Nothing there.
  }
  try {
    const raw = area?.getItem(PENDING_LEGACY_KEY);
    if (raw) found.push(...asPending(JSON.parse(raw)));
  } catch {
    // Nothing there.
  }
  const unique = new Map<string, Pending>();
  for (const p of found) unique.set(`${p.key}\n${p.gen}`, p);
  return [...unique.values()];
}

async function writePending(area: SessionArea | null, list: Pending[]): Promise<boolean> {
  let saved = false;
  try {
    await withRetries(() =>
      run<void>('pending', 'readwrite', (store, done) => {
        if (list.length) store.put(list, 'keys');
        else store.delete('keys');
        done(undefined);
      }),
    );
    saved = true;
  } catch {
    // Try the other place.
  }
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(PENDING_CACHE);
      if (list.length) {
        await cache.put(
          PENDING_URL,
          new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json' } }),
        );
      } else {
        await cache.delete(PENDING_URL);
      }
      saved = true;
    }
  } catch {
    // Try the last place.
  }
  try {
    if (area) {
      if (list.length) area.setItem(PENDING_LEGACY_KEY, JSON.stringify(list));
      else area.removeItem(PENDING_LEGACY_KEY);
      saved = true;
    }
  } catch {
    // Nowhere else to keep it.
  }
  return saved;
}

async function addPending(area: SessionArea | null, entry: Pending): Promise<boolean> {
  const list = (await readPending(area)).filter((p) => p.key !== entry.key);
  return writePending(area, [...list, entry]);
}

async function dropPending(area: SessionArea | null, key: string): Promise<void> {
  const list = await readPending(area);
  if (list.some((p) => p.key === key))
    await writePending(
      area,
      list.filter((p) => p.key !== key),
    );
}

/**
 * Storage for the Supabase client; each call is one tab. `legacy` is where sessions were kept
 * before (localStorage); `filter` can refuse values (debug builds only accept their test accounts).
 */
export function durableSessionStorage(
  legacy: () => SessionArea | null | undefined,
  filter: (value: string) => boolean = () => true,
) {
  /** The generation this tab last read or wrote, per key. */
  const seen = new Map<string, number>();
  /** Keys whose removal failed on this tab: they read as empty until the app opens again. */
  const hidden = new Set<string>();
  let signIns = 0;
  let signOuts = 0;
  let signOutDone: Promise<void> = Promise.resolve();
  let removalFailedInSignOut = false;
  let lastRemovalNoted = true;

  const legacyArea = () => {
    try {
      return legacy() ?? null;
    } catch {
      return null;
    }
  };
  const forgetLegacy = (key: string) => {
    try {
      legacyArea()?.removeItem(key);
    } catch {
      // Nothing to clean up.
    }
  };

  /** Removes the key; with `onlyAt`, only if nothing was saved since that generation. */
  async function removeNow(key: string, onlyAt?: number | null): Promise<boolean> {
    const gen = await withRetries(() =>
      run<number | 'newer'>('session', 'readwrite', (store, done) => {
        const current = store.get(genKey(key));
        current.onsuccess = () => {
          const gen = asGen(current.result);
          if (onlyAt !== undefined && onlyAt !== null && gen !== onlyAt) {
            done('newer');
            return;
          }
          store.delete(valueKey(key));
          store.put(true, copiedKey(key));
          store.put(gen + 1, genKey(key));
          done(gen + 1);
        };
      }),
    );
    if (gen === 'newer') return false;
    seen.set(key, gen);
    forgetLegacy(key);
    return true;
  }

  /**
   * Removes what a sign-out that could not be saved left behind, unless something newer was saved
   * since. A removal that still fails keeps the key hidden on this tab.
   */
  async function settlePending(): Promise<void> {
    for (const p of await readPending(legacyArea())) {
      try {
        await removeNow(p.key, p.gen);
        await dropPending(legacyArea(), p.key);
      } catch {
        hidden.add(p.key);
      }
    }
  }

  const storage = {
    async getItem(key: string): Promise<string | null> {
      if (signOuts > 0 || hidden.has(key)) return null;
      await settlePending();
      if (hidden.has(key)) return null;
      try {
        const stored = await run<{ value: string | null; copied: boolean; gen: number }>(
          'session',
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
          run<{ value: string | null; gen: number }>('session', 'readwrite', (store, done) => {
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
      if (!filter(value)) return;
      const signIn = signIns > 0 || isVerifier(key);
      if (signIn) {
        // A sign-in waits for a sign-out in progress on this tab, then saves.
        await signOutDone;
      } else {
        // A refresh: only of a session this tab read, still current, and not being removed.
        if (signOuts > 0 || hidden.has(key) || !seen.has(key)) return;
        if ((await readPending(legacyArea())).some((p) => p.key === key)) return;
      }
      const expected = seen.get(key);
      const outcome = await withRetries(() =>
        run<number | 'stale'>('session', 'readwrite', (store, done) => {
          const current = store.get(genKey(key));
          current.onsuccess = () => {
            const gen = asGen(current.result);
            if (!signIn && gen !== expected) {
              done('stale');
              return;
            }
            store.put(value, valueKey(key));
            store.put(true, copiedKey(key));
            store.put(gen + 1, genKey(key));
            done(gen + 1);
          };
        }),
      );
      if (outcome === 'stale') return;
      seen.set(key, outcome);
      if (signIn) {
        hidden.delete(key);
        await dropPending(legacyArea(), key);
      }
    },

    async removeItem(key: string): Promise<void> {
      // During a sign-out the removal always happens; otherwise (the SDK dropping a session whose
      // refresh failed) only if nothing was saved since this tab read it.
      const signOut = signOuts > 0;
      if (!signOut && !isVerifier(key) && !seen.has(key)) return;
      const onlyAt = signOut ? undefined : seen.get(key);
      try {
        await removeNow(key, onlyAt);
        hidden.delete(key);
        await dropPending(legacyArea(), key);
      } catch (error) {
        const report = signOut ? !removalFailedInSignOut : !hidden.has(key);
        if (signOut) removalFailedInSignOut = true;
        if (!hidden.has(key)) {
          hidden.add(key);
          lastRemovalNoted = await addPending(legacyArea(), { key, gen: seen.get(key) ?? null });
        }
        // The first failure is reported; once hidden and noted, the SDK may finish signing out.
        if (report) throw error;
      }
    },

    async signingIn<T>(work: () => Promise<T>): Promise<T> {
      signIns++;
      try {
        return await work();
      } finally {
        signIns--;
      }
    },

    async signingOut<T>(work: () => Promise<T>): Promise<T> {
      if (signOuts === 0) {
        removalFailedInSignOut = false;
        lastRemovalNoted = true;
      }
      signOuts++;
      let finish: () => void = () => {};
      const done = new Promise<void>((resolve) => (finish = resolve));
      const previous = signOutDone;
      signOutDone = Promise.all([previous, done]).then(() => undefined);
      try {
        return await work();
      } finally {
        signOuts--;
        finish();
      }
    },

    /** Whether the note about the last failed removal could be kept somewhere. */
    removalNoted() {
      return lastRemovalNoted;
    },
  };
  return storage;
}

export type DurableSessionStorage = ReturnType<typeof durableSessionStorage>;

/** For tests: closes the databases, as if the app were closed, and stops any simulated failure. */
export async function closeSessionStoreForTests(): Promise<void> {
  for (const opening of dbs.values()) (await opening)?.close();
  dbs.clear();
  fault = null;
}

/** For tests: makes transactions abort (when `check` says so) until set back to null. */
export function failSessionStoreForTests(
  check: ((part: Part, mode: IDBTransactionMode) => boolean) | null,
) {
  fault = check;
}
