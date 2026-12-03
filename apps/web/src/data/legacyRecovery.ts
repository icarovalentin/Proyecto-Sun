import { SunDatabase } from '@sun/data';
import { getNativeSqliteBridge, readLegacyNativeRows, type NativeKvRow } from './nativeSqlite';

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
type LegacyTable = (typeof TABLES)[number];
type Rows = Record<LegacyTable, unknown[]>;
export interface LegacyBackup {
  source: 'indexeddb' | 'sqlite' | 'guest' | 'guest-sqlite';
  json: string;
  nativeUnavailable?: boolean;
}

function emptyRows(): Rows {
  return {
    profiles: [],
    institutions: [],
    guardias: [],
    cobros: [],
    holidays: [],
    outbox: [],
    trash: [],
    meta: [],
  };
}

function backup(
  source: LegacyBackup['source'],
  rows: Rows,
  invalidRows: NativeKvRow[] = [],
): LegacyBackup {
  const prefs = rows.meta.find(
    (row) => typeof row === 'object' && row !== null && 'key' in row && row.key === 'device:prefs',
  ) as { value?: string } | undefined;
  let parsedPrefs: unknown;
  try {
    parsedPrefs = prefs?.value ? JSON.parse(prefs.value) : undefined;
  } catch {
    parsedPrefs = undefined;
  }
  return {
    source,
    json: JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        profile:
          rows.profiles.find(
            (profile) =>
              typeof profile === 'object' &&
              profile !== null &&
              'deletedAt' in profile &&
              !profile.deletedAt,
          ) ??
          rows.profiles[0] ??
          null,
        institutions: rows.institutions,
        guardias: rows.guardias,
        cobros: rows.cobros,
        prefs: parsedPrefs,
        legacy: { ...rows, invalidRows },
      },
      null,
      2,
    ),
  };
}

function hasGuestUserRecords(rows: Rows): boolean {
  return (
    rows.profiles.length > 0 ||
    rows.institutions.length > 0 ||
    rows.guardias.length > 0 ||
    rows.cobros.length > 0
  );
}

/** Read both historical stores independently. Neither source identifies an account owner. */
export async function readLegacyBackups(
  readNative: () => Promise<NativeKvRow[]> = readLegacyNativeRows,
  includeGuest = false,
  readGuestNative: () => Promise<NativeKvRow[]> = async () =>
    (await getNativeSqliteBridge()?.dumpAll())?.rows ?? [],
): Promise<LegacyBackup[]> {
  const results: LegacyBackup[] = [];
  if (await SunDatabase.exists('sun')) {
    const db = new SunDatabase('sun');
    try {
      const rows = await db.transaction('r', db.tables, async () => {
        const result = emptyRows();
        for (const table of TABLES) result[table] = await db[table].toArray();
        return result;
      });
      if (TABLES.some((table) => rows[table].length)) results.push(backup('indexeddb', rows));
    } finally {
      db.close();
    }
  }
  if (includeGuest && (await SunDatabase.exists('sun:guest'))) {
    const db = new SunDatabase('sun:guest');
    try {
      const rows = await db.transaction('r', db.tables, async () => {
        const result = emptyRows();
        for (const table of TABLES) result[table] = await db[table].toArray();
        return result;
      });
      if (hasGuestUserRecords(rows)) results.push(backup('guest', rows));
    } finally {
      db.close();
    }
  }
  let nativeRows: NativeKvRow[] = [];
  let nativeError: unknown;
  try {
    nativeRows = await readNative();
  } catch (error) {
    nativeError = error;
  }
  if (nativeRows.length) {
    const rows = emptyRows();
    const invalidRows: NativeKvRow[] = [];
    for (const row of nativeRows) {
      if (!TABLES.includes(row.tbl as LegacyTable)) {
        invalidRows.push(row);
        continue;
      }
      try {
        rows[row.tbl as LegacyTable].push(JSON.parse(row.payload));
      } catch {
        invalidRows.push(row);
      }
    }
    results.push(backup('sqlite', rows, invalidRows));
  }
  if (includeGuest) {
    let guestRows: NativeKvRow[] = [];
    try {
      guestRows = await readGuestNative();
    } catch (error) {
      nativeError = error;
    }
    if (guestRows.length) {
      const rows = emptyRows();
      const invalidRows: NativeKvRow[] = [];
      for (const row of guestRows) {
        if (!TABLES.includes(row.tbl as LegacyTable)) {
          invalidRows.push(row);
          continue;
        }
        try {
          rows[row.tbl as LegacyTable].push(JSON.parse(row.payload));
        } catch {
          invalidRows.push(row);
        }
      }
      if (hasGuestUserRecords(rows) || invalidRows.length)
        results.push(backup('guest-sqlite', rows, invalidRows));
    }
  }
  if (nativeError) {
    if (!results.length) throw nativeError;
    results[0]!.nativeUnavailable = true;
  }
  return results;
}
