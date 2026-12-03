import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import type { NativeKvRow, NativeSqliteBridge } from '../src/data/nativeSqlite';
import { SunStore } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(now: string): Clock {
  return { now: () => now };
}

class InMemoryNativeSqlite implements NativeSqliteBridge {
  rows: NativeKvRow[] = [];

  async dumpAll(): Promise<{ rows: NativeKvRow[] }> {
    return { rows: this.rows.map((r) => ({ ...r })) };
  }

  async saveSnapshot(options: { rows: NativeKvRow[] }): Promise<void> {
    this.rows = options.rows.map((r) => ({ ...r }));
  }

  async wipeAll(): Promise<void> {
    this.rows = [];
  }
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('Native Android SQLite mirror (F2-2)', () => {
  it('mirrors mutations to native SQLite and restores if WebView IndexedDB is wiped', async () => {
    const bridge = new InMemoryNativeSqlite();
    const db1 = new SunDatabase(`sun-native-1-${++seq}`);
    dbs.push(db1);

    const store1 = new SunStore({
      db: db1,
      clock: fakeClock('2026-12-03T10:00:00Z'),
      nowDate: () => new Date('2026-12-03T10:00:00Z'),
      nativeBridge: bridge,
    });
    await store1.init();

    await store1.saveProfile({ displayName: 'Dra. Laura Giménez' });
    await store1.savePrefs({ regProf: '55443', ci: '3.210.987' });
    const inst = await store1.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store1.saveGuardia(inst.id, { date: '2026-12-01', start: '07:00', end: '19:00' });

    expect(bridge.rows.length).toBeGreaterThan(0);

    // Simulate Android clearing WebView IndexedDB while native SQLite survives
    const db2 = new SunDatabase(`sun-native-2-${++seq}`);
    dbs.push(db2);
    const store2 = new SunStore({
      db: db2,
      clock: fakeClock('2026-12-03T11:00:00Z'),
      nowDate: () => new Date('2026-12-03T11:00:00Z'),
      nativeBridge: bridge,
    });
    const restored = await store2.init();

    expect(restored.profile?.displayName).toBe('Dra. Laura Giménez');
    expect(restored.prefs.regProf).toBe('55443');
    expect(restored.prefs.ci).toBe('3.210.987');
    expect(restored.institutions).toHaveLength(1);
    expect(restored.institutions[0]?.name).toBe('IPS Ingavi');
    expect(restored.guardias).toHaveLength(1);
    expect(restored.pendingChanges).toBeGreaterThan(0);
  });

  it('seeds native SQLite from existing IndexedDB on first launch after upgrade', async () => {
    const db = new SunDatabase(`sun-native-seed-${++seq}`);
    dbs.push(db);

    const legacyStore = new SunStore({
      db,
      clock: fakeClock('2026-12-03T10:00:00Z'),
      nowDate: () => new Date('2026-12-03T10:00:00Z'),
      nativeBridge: null,
    });
    await legacyStore.refresh();
    await legacyStore.saveProfile({ displayName: 'Dr. Carlos Ruiz' });

    const bridge = new InMemoryNativeSqlite();
    const upgradedStore = new SunStore({
      db,
      clock: fakeClock('2026-12-03T10:05:00Z'),
      nowDate: () => new Date('2026-12-03T10:05:00Z'),
      nativeBridge: bridge,
    });
    await upgradedStore.init();

    expect(bridge.rows.some((r) => r.tbl === 'profiles' && r.payload.includes('Carlos Ruiz'))).toBe(
      true,
    );
  });

  it('clears native SQLite on wipeLocalData', async () => {
    const bridge = new InMemoryNativeSqlite();
    const db = new SunDatabase(`sun-native-wipe-${++seq}`);
    dbs.push(db);

    const store = new SunStore({
      db,
      clock: fakeClock('2026-12-03T10:00:00Z'),
      nowDate: () => new Date('2026-12-03T10:00:00Z'),
      nativeBridge: bridge,
    });
    await store.init();
    await store.saveProfile({ displayName: 'Teste' });
    expect(bridge.rows.length).toBeGreaterThan(0);

    await store.wipeLocalData();
    expect(bridge.rows).toHaveLength(0);
  });
});
