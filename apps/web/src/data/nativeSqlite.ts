import { Capacitor, registerPlugin } from '@capacitor/core';
import type { SunDatabase } from '@sun/data';

export interface NativeKvRow {
  tbl: string;
  rowKey: string;
  payload: string;
}

export interface NativeSqliteBridge {
  dumpAll(): Promise<{ rows: NativeKvRow[] }>;
  saveSnapshot(options: { rows: NativeKvRow[] }): Promise<void>;
  wipeAll(): Promise<void>;
}

const TABLES = [
  'profiles',
  'institutions',
  'guardias',
  'cobros',
  'pagos',
  'holidays',
  'validatedCalendars',
  'outbox',
  'trash',
  'meta',
] as const;

type TableName = (typeof TABLES)[number];

interface NativeAccountPlugin {
  dumpLegacy(): Promise<{ rows: NativeKvRow[] }>;
  dumpAll(options: { accountId: string }): Promise<{ rows: NativeKvRow[] }>;
  saveSnapshot(options: { accountId: string; rows: NativeKvRow[] }): Promise<void>;
  wipeAll(options: { accountId: string }): Promise<void>;
  eraseAccount(options: { accountId: string }): Promise<void>;
}

export interface NativeAccountBridge extends NativeSqliteBridge {
  eraseAccount(): Promise<void>;
}

const plugin = registerPlugin<NativeAccountPlugin>('SunSqlite');

/** The legacy unowned mirror remains on disk and is inaccessible through this bridge. */
export function getNativeSqliteBridge(accountId?: string): NativeAccountBridge | null {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isNativePlatform()) return null;
  accountId ??= 'guest';
  return {
    dumpAll: () => plugin.dumpAll({ accountId }),
    saveSnapshot: ({ rows }) => plugin.saveSnapshot({ accountId, rows }),
    wipeAll: () => plugin.wipeAll({ accountId }),
    eraseAccount: () => plugin.eraseAccount({ accountId }),
  };
}

/** Read the historical unowned mirror without modifying it. */
export async function readLegacyNativeRows(): Promise<NativeKvRow[]> {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isNativePlatform()) return [];
  return (await plugin.dumpLegacy()).rows;
}

function rowKeyFor(tbl: TableName, item: Record<string, unknown>, fallbackIdx: number): string {
  if (tbl === 'meta') return String(item.key ?? fallbackIdx);
  if (tbl === 'outbox' || tbl === 'trash') return String(item.seq ?? fallbackIdx);
  return String(item.id ?? fallbackIdx);
}

/**
 * Restores all Dexie tables from native Android SQLite when WebView storage was evicted,
 * or seeds native SQLite on first launch after upgrading from WebView-only storage.
 */
export async function restoreFromNativeIfNeeded(
  db: SunDatabase,
  bridge: NativeSqliteBridge,
): Promise<'restored' | 'seeded' | 'noop'> {
  const counts = await Promise.all(TABLES.map((table) => db[table].count()));
  const hasLocalRows = counts.some((count) => count > 0);

  const { rows } = await bridge.dumpAll();

  if (!hasLocalRows && rows.length > 0) {
    const grouped = new Map<TableName, unknown[]>();
    for (const tbl of TABLES) grouped.set(tbl, []);

    for (const row of rows) {
      if (!grouped.has(row.tbl as TableName)) continue;
      try {
        grouped.get(row.tbl as TableName)!.push(JSON.parse(row.payload));
      } catch {
        // Ignore malformed row rather than aborting full restore.
      }
    }

    const dexieTables = TABLES.map((t) => db[t]);
    await db.transaction('rw', dexieTables, async () => {
      for (const tbl of TABLES) {
        const items = grouped.get(tbl)!;
        if (items.length > 0) {
          await (db[tbl] as unknown as { bulkPut(items: unknown[]): Promise<unknown> }).bulkPut(
            items,
          );
        }
      }
    });
    return 'restored';
  }

  if (hasLocalRows && rows.length === 0) {
    await persistToNative(db, bridge);
    return 'seeded';
  }

  return 'noop';
}

/** Captures a consistent read snapshot of all Dexie tables and writes it to native SQLite. */
export async function persistToNative(db: SunDatabase, bridge: NativeSqliteBridge): Promise<void> {
  const dexieTables = TABLES.map((t) => db[t]);
  const snapshot = await db.transaction('r', dexieTables, async () => {
    const out: NativeKvRow[] = [];
    for (const tbl of TABLES) {
      const items = await (
        db[tbl] as unknown as { toArray(): Promise<Record<string, unknown>[]> }
      ).toArray();
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        out.push({
          tbl,
          rowKey: rowKeyFor(tbl, item, i),
          payload: JSON.stringify(item),
        });
      }
    }
    return out;
  });

  await bridge.saveSnapshot({ rows: snapshot });
}
