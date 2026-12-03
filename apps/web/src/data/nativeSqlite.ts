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
  'holidays',
  'outbox',
  'trash',
  'meta',
] as const;

type TableName = (typeof TABLES)[number];

let cachedBridge: NativeSqliteBridge | null | undefined;

/** Returns the native Android SQLite bridge when running inside Capacitor native, else null. */
export function getNativeSqliteBridge(): NativeSqliteBridge | null {
  if (cachedBridge !== undefined) return cachedBridge;
  try {
    if (!Capacitor.isNativePlatform()) {
      cachedBridge = null;
      return null;
    }
    cachedBridge = registerPlugin<NativeSqliteBridge>('SunSqlite');
    return cachedBridge;
  } catch {
    cachedBridge = null;
    return null;
  }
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
  const localCount =
    (await db.profiles.count()) +
    (await db.institutions.count()) +
    (await db.guardias.count()) +
    (await db.cobros.count()) +
    (await db.meta.count());

  const { rows } = await bridge.dumpAll();

  if (localCount === 0 && rows.length > 0) {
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

  if (localCount > 0 && rows.length === 0) {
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
