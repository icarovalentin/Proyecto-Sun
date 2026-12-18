import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { SunDatabase } from '@sun/data';
import type { NativeKvRow, NativeSqliteBridge } from '../src/data/nativeSqlite';
import { SunStore } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

class InMemoryNativeSqlite implements NativeSqliteBridge {
  rows: NativeKvRow[] = [];

  async dumpAll(): Promise<{ rows: NativeKvRow[] }> {
    return { rows: this.rows.map((row) => ({ ...row })) };
  }

  async saveSnapshot({ rows }: { rows: NativeKvRow[] }): Promise<void> {
    this.rows = rows.map((row) => ({ ...row }));
  }

  async wipeAll(): Promise<void> {
    this.rows = [];
  }
}

function createStore(
  name = `sun-theme-contract-${++seq}`,
  nativeBridge: NativeSqliteBridge | null = null,
) {
  const db = new SunDatabase(name);
  dbs.push(db);
  const store = new SunStore({
    db,
    clock: { now: () => '2026-12-17T12:00:00.000Z' },
    nowDate: () => new Date('2026-12-17T12:00:00.000Z'),
    nativeBridge,
  });
  return { db, store, name };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('V11-2 theme persistence contract', () => {
  it('persists theme in local meta, backup JSON and native SQLite recovery', async () => {
    const bridge = new InMemoryNativeSqlite();
    const first = createStore(undefined, bridge);
    await first.store.init();
    await first.store.savePrefs({ theme: 'oscuro' });

    expect(first.store.getSnapshot().prefs.theme).toBe('oscuro');
    const nativePrefs = bridge.rows.find(
      (row) => row.tbl === 'meta' && row.rowKey === 'device:prefs',
    );
    expect(nativePrefs ? JSON.parse(nativePrefs.payload).value : '').toContain('"theme":"oscuro"');

    const backup = await first.store.exportBackupJson();
    first.db.close();

    const restored = createStore(first.name, bridge);
    const restoredState = await restored.store.init();
    expect(restoredState.prefs.theme).toBe('oscuro');

    const imported = createStore();
    await imported.store.init();
    await imported.store.importBackupJson(backup);
    expect(imported.store.getSnapshot().prefs.theme).toBe('oscuro');
  });

  it('falls back to claro for an invalid persisted or imported theme mode', async () => {
    const stored = createStore();
    await stored.db.meta.put({
      key: 'device:prefs',
      value: JSON.stringify({ theme: 'sepia' }),
    });
    expect((await stored.store.init()).prefs.theme).toBe('claro');

    const backup = JSON.parse(await stored.store.exportBackupJson()) as {
      prefs: { theme: string };
    };
    backup.prefs.theme = 'sepia';
    await stored.store.importBackupJson(JSON.stringify(backup));
    expect(stored.store.getSnapshot().prefs.theme).toBe('claro');
  });
});
