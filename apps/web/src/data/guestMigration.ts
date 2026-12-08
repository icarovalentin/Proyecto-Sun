import { SunDatabase } from '@sun/data';
import { hasGuestRecords } from './accessGate';
import { openAccountStore } from './accountStorage';
import { getNativeSqliteBridge } from './nativeSqlite';
import type { SunStore } from './store';

/**
 * Reads the former guest workspace for the mandatory last-call migration.
 * This is deliberately separate from LegacyRecovery, which no longer exposes guest sources.
 */
export async function readGuestMigrationBackup(): Promise<string | null> {
  const bridge = getNativeSqliteBridge();
  const [databaseExists, nativeRows] = await Promise.all([
    SunDatabase.exists('sun:guest'),
    bridge ? bridge.dumpAll().then((result) => result.rows) : Promise.resolve([]),
  ]);
  if (!databaseExists && nativeRows.length === 0) return null;

  const guest = openAccountStore(null);
  try {
    await guest.init();
    if (!hasGuestRecords(guest.getSnapshot())) return null;
    return await guest.exportBackupJson();
  } finally {
    guest.db.close();
  }
}

/** Clears guest data only after the caller confirms a successful export or migration. */
export async function clearGuestDataAfterConfirmation(activeStore?: SunStore): Promise<void> {
  const guest = activeStore && !activeStore.db.accountId ? activeStore : openAccountStore(null);
  try {
    // wipeLocalData treats native cleanup as best effort; this last-call gate must not report
    // confirmed erasure while the Android mirror still holds a restorable copy of guest data.
    await getNativeSqliteBridge()?.wipeAll();
    await guest.wipeLocalData();
  } finally {
    if (guest !== activeStore) guest.db.close();
  }
}
