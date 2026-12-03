import {
  ACCOUNT_DELETION_KEY,
  SunDatabase,
  accountAuthorization,
  withSyncLock,
  type SupabaseClient,
} from '@sun/data';
import type { AuthResult } from './auth';
import { getNativeSqliteBridge, type NativeAccountBridge } from './nativeSqlite';
import { SunStore } from './store';

export function openAccountStore(accountId: string | null): SunStore {
  return new SunStore({
    db: accountId ? SunDatabase.forAccount(accountId) : new SunDatabase('sun:guest'),
    nativeBridge: getNativeSqliteBridge(accountId ?? undefined),
  });
}

/** The marker also prevents a signed-out tab with an old JWT from restarting sync. */
async function purgeAccountCache(db: SunDatabase, bridge: NativeAccountBridge | null) {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      if (table.name === 'meta') await db.meta.where('key').notEqual(ACCOUNT_DELETION_KEY).delete();
      else await table.clear();
    }
  });
  await bridge?.eraseAccount();
}

/** Keep initialization and native restore under the same lock as sync and erasure. */
export async function initializeAccountStore(
  store: SunStore,
  bridge = getNativeSqliteBridge(store.db.accountId ?? undefined),
): Promise<boolean> {
  const { db } = store;
  if (!db.accountId) {
    await store.init();
    return true;
  }
  return withSyncLock(db, async () => {
    if (await db.meta.get(ACCOUNT_DELETION_KEY)) {
      await purgeAccountCache(db, bridge);
      return false;
    }
    await store.init();
    return true;
  });
}

export async function eraseAccount(
  store: SunStore,
  client: SupabaseClient,
  bridge = getNativeSqliteBridge(store.db.accountId ?? undefined),
): Promise<AuthResult> {
  const { db } = store;
  const accountId = db.accountId;
  if (!accountId) return { ok: false, message: 'account_session_changed' };
  return withSyncLock(db, async () => {
    try {
      if (!(await db.meta.get(ACCOUNT_DELETION_KEY))) {
        const { header } = await accountAuthorization(client, accountId);
        const { error } = await client.rpc('delete_my_account').setHeader('Authorization', header);
        if (error) return { ok: false, message: error.message };
        await db.meta.put({ key: ACCOUNT_DELETION_KEY, value: 'confirmed' });
      }
      await purgeAccountCache(db, bridge);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });
}
