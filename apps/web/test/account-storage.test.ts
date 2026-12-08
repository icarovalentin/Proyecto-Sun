import 'fake-indexeddb/auto';
import { ACCOUNT_DELETION_KEY, SunDatabase, withSyncLock, type SupabaseClient } from '@sun/data';
import { DEFAULT_TIMES } from '@sun/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eraseAccount, openAccountStore, initializeAccountStore } from '../src/data/accountStorage';
import {
  clearGuestDataAfterConfirmation,
  readGuestMigrationBackup,
} from '../src/data/guestMigration';
import type { NativeAccountBridge, NativeKvRow } from '../src/data/nativeSqlite';

const mirrors = vi.hoisted(() => new Map<string, NativeKvRow[]>());
const nativeFailures = vi.hoisted(() => ({ wipeAll: false }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true },
  registerPlugin: (name: string) =>
    name === 'SunSqlite'
      ? {
          dumpAll: async ({ accountId }: { accountId: string }) => ({
            rows: structuredClone(mirrors.get(accountId) ?? []),
          }),
          saveSnapshot: async ({ accountId, rows }: { accountId: string; rows: NativeKvRow[] }) => {
            mirrors.set(accountId, structuredClone(rows));
          },
          wipeAll: async ({ accountId }: { accountId: string }) => {
            if (nativeFailures.wipeAll) throw new Error('native wipe failed');
            mirrors.delete(accountId);
          },
          eraseAccount: async ({ accountId }: { accountId: string }) => {
            mirrors.delete(accountId);
          },
        }
      : {},
}));

const accountA = 'aaaaaaaa-0000-4000-8000-000000000001';
const accountB = 'bbbbbbbb-0000-4000-8000-000000000002';

function fakeClient(
  account: () => string,
  erase: (header: string) => Promise<{ error: null | { message: string } }>,
) {
  return {
    auth: {
      getSession: async () => {
        const id = account();
        return { data: { session: { user: { id }, access_token: `test-${id}` } }, error: null };
      },
    },
    rpc: (name: string) => {
      expect(name).toBe('delete_my_account');
      return {
        setHeader: (key: string, value: string) => {
          expect(key).toBe('Authorization');
          return erase(value);
        },
      };
    },
  } as unknown as SupabaseClient;
}

afterEach(async () => {
  nativeFailures.wipeAll = false;
  mirrors.clear();
  for (const db of [
    SunDatabase.forAccount(accountA),
    SunDatabase.forAccount(accountB),
    new SunDatabase('sun'),
    new SunDatabase('sun:guest'),
  ]) {
    await db.delete();
  }
});

describe('account storage', () => {
  it('restores only the account mirror after WebView eviction and ignores unowned legacy data', async () => {
    const legacy = new SunDatabase('sun');
    await legacy.meta.put({
      key: 'device:prefs',
      value: JSON.stringify({ email: 'legacy@example.test' }),
    });
    mirrors.set('legacy', [{ tbl: 'meta', rowKey: 'device:prefs', payload: 'legacy-payload' }]);
    const alice = openAccountStore(accountA);
    await alice.init();
    await alice.savePrefs({ email: 'alice@example.test', profession: 'Médica' });
    await alice.db.delete();

    const bob = openAccountStore(accountB);
    const restored = openAccountStore(accountA);
    expect((await bob.init()).prefs.email).toBe('');
    expect((await restored.init()).prefs.email).toBe('alice@example.test');
    expect((await restored.repo.list('profiles'))[0]?.id).toBe(accountA);
    expect(await legacy.meta.count()).toBe(1);
    expect(mirrors.get('legacy')).toHaveLength(1);
  });

  it('uses an evicted guest Android mirror only for last-call migration and keeps it until confirmation', async () => {
    const guest = openAccountStore(null);
    await guest.init();
    await guest.savePrefs({ email: 'guest@example.test' });
    await guest.saveInstitution({
      name: 'Guest hospital',
      color: '#0D9488',
      rates: {
        diurna: { semana: 1, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    });
    expect(mirrors.has('guest')).toBe(true);
    await guest.db.delete();

    const backup = await readGuestMigrationBackup();
    expect(backup).not.toBeNull();
    expect(JSON.parse(backup!).prefs.email).toBe('guest@example.test');
    expect(JSON.parse(backup!).institutions[0].name).toBe('Guest hospital');
    expect(mirrors.has('guest')).toBe(true);

    const account = openAccountStore(accountA);
    expect((await account.init()).prefs.email).toBe('');
    expect(mirrors.has(accountA)).toBe(false);

    await clearGuestDataAfterConfirmation(account);
    expect(mirrors.has('guest')).toBe(false);
    expect((await openAccountStore(null).init()).institutions).toEqual([]);
  });

  it('fails closed and preserves guest records when native cleanup fails', async () => {
    const guest = openAccountStore(null);
    await guest.init();
    await guest.saveInstitution({
      name: 'Guest hospital',
      color: '#0D9488',
      rates: {
        diurna: { semana: 1, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    });
    nativeFailures.wipeAll = true;

    await expect(clearGuestDataAfterConfirmation(guest)).rejects.toThrow('native wipe failed');
    expect(await guest.db.institutions.count()).toBe(1);
    expect(mirrors.has('guest')).toBe(true);
  });

  it('waits for captured account sync, then erases only that account if the session switches', async () => {
    const alice = openAccountStore(accountA);
    const bob = openAccountStore(accountB);
    await alice.init();
    await bob.init();
    await alice.savePrefs({ email: 'alice@example.test' });
    await alice.db.meta.put({ key: 'cursor:profiles', value: 'old-cursor' });
    await bob.savePrefs({ email: 'bob@example.test' });
    let active = accountA;
    const erase = vi.fn(async (header: string) => {
      expect(header).toBe(`Bearer test-${accountA}`);
      active = accountB;
      return { error: null };
    });

    let release!: () => void;
    let entered!: () => void;
    const locked = new Promise<void>((resolve) => (entered = resolve));
    const pendingSync = withSyncLock(alice.db, async () => {
      entered();
      await new Promise<void>((resolve) => (release = resolve));
    });
    await locked;
    const deletion = eraseAccount(
      alice,
      fakeClient(() => active, erase),
    );
    expect(erase).not.toHaveBeenCalled();
    release();
    await pendingSync;

    await expect(deletion).resolves.toEqual({ ok: true });
    expect(await alice.db.profiles.count()).toBe(0);
    expect(await alice.db.outbox.count()).toBe(0);
    expect(await alice.db.meta.toArray()).toEqual([
      { key: ACCOUNT_DELETION_KEY, value: 'confirmed' },
    ]);
    expect(mirrors.has(accountA)).toBe(false);
    expect(mirrors.has(accountB)).toBe(true);
    expect((await bob.refresh()).prefs.email).toBe('bob@example.test');
    await expect(alice.saveProfile({ displayName: 'Stale view' })).rejects.toThrow(
      'account_deleted',
    );
  });

  it('keeps the cache after RPC rejection and retries local erasure after an Android failure', async () => {
    const store = openAccountStore(accountA);
    await store.init();
    await store.savePrefs({ email: 'alice@example.test' });
    const rejected = fakeClient(
      () => accountA,
      async () => ({ error: { message: 'offline' } }),
    );
    await expect(eraseAccount(store, rejected)).resolves.toEqual({ ok: false, message: 'offline' });
    expect((await store.refresh()).prefs.email).toBe('alice@example.test');

    const wipe = vi
      .fn()
      .mockRejectedValueOnce(new Error('SQLite unavailable'))
      .mockResolvedValue(undefined);
    const bridge: NativeAccountBridge = {
      eraseAccount: wipe,
      dumpAll: async () => ({ rows: [] }),
      saveSnapshot: async () => {},
      wipeAll: async () => {},
    };
    const accepted = fakeClient(
      () => accountA,
      async () => ({ error: null }),
    );
    await expect(eraseAccount(store, accepted, bridge)).resolves.toEqual({
      ok: false,
      message: 'SQLite unavailable',
    });
    await expect(initializeAccountStore(store, bridge)).resolves.toBe(false);
    expect(wipe).toHaveBeenCalledTimes(2);
    expect(await store.db.profiles.count()).toBe(0);
  });
});
