import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { DEFAULT_TIMES } from '@sun/core';
import { openAccountStore } from '../src/data/accountStorage';
import { readLegacyBackups } from '../src/data/legacyRecovery';
import type { NativeKvRow } from '../src/data/nativeSqlite';

const now = '2026-12-02T12:00:00.000Z';
const institution = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Legacy hospital',
  color: '#0D9488',
  rates: {
    diurna: { semana: 1, finde: null, feriado: null },
    nocturna: { semana: null, finde: null, feriado: null },
  },
  times: DEFAULT_TIMES,
  diaPago: 5,
  createdAt: now,
  updatedAt: now,
  deletedAt: null,
};

afterEach(async () => {
  for (const name of ['sun', 'sun:guest', 'sun:account:aaaaaaaa-0000-4000-8000-000000000001']) {
    const db = new SunDatabase(name);
    await db.delete();
  }
});

describe('legacy upgrade recovery', () => {
  it('offers the original guest database as a backup without assigning it to an account', async () => {
    const old = new SunDatabase('sun');
    await old.institutions.put(institution);
    await old.outbox.add({ entity: 'institutions', id: institution.id, queuedAt: now });
    const account = openAccountStore('aaaaaaaa-0000-4000-8000-000000000001');
    const guest = openAccountStore(null);
    await account.init();
    await guest.init();

    const backups = await readLegacyBackups(async () => []);
    expect(backups).toHaveLength(1);
    const backup = JSON.parse(backups[0]!.json);
    expect(backup.institutions).toEqual([institution]);
    expect(backup.legacy.outbox).toHaveLength(1);
    expect(await account.db.institutions.count()).toBe(0);
    expect(await guest.db.institutions.count()).toBe(0);

    await guest.importBackupJson(backups[0]!.json);
    expect((await guest.refresh()).institutions[0]?.name).toBe('Legacy hospital');
    expect(await old.institutions.get(institution.id)).toEqual(institution);
    expect(await old.outbox.count()).toBe(1);
    old.close();
  });

  it('imports only after explicit selection into the intended account and preserves the original', async () => {
    const legacy = new SunDatabase('sun');
    await legacy.institutions.put(institution);
    const [backup] = await readLegacyBackups(async () => []);
    const alice = openAccountStore('aaaaaaaa-0000-4000-8000-000000000001');
    const guest = openAccountStore(null);
    await alice.init();
    await guest.init();

    expect(await alice.db.institutions.count()).toBe(0);
    await alice.importBackupJson(backup!.json);
    expect((await alice.refresh()).institutions[0]?.name).toBe('Legacy hospital');
    expect(await alice.db.outbox.count()).toBe(1);
    expect(await guest.db.institutions.count()).toBe(0);
    expect(await legacy.institutions.count()).toBe(1);
    legacy.close();
  });

  it('offers guest data to a signed-in account only after explicit adoption', async () => {
    const guest = openAccountStore(null);
    await guest.init();
    await guest.db.institutions.put(institution);
    const account = openAccountStore('aaaaaaaa-0000-4000-8000-000000000001');
    await account.init();

    const backups = await readLegacyBackups(async () => [], true);
    const guestBackup = backups.find((item) => item.source === 'guest');
    expect(guestBackup).toBeDefined();
    expect(await account.db.institutions.count()).toBe(0);
    await account.importBackupJson(guestBackup!.json);
    expect((await account.refresh()).institutions[0]?.name).toBe('Legacy hospital');
    expect(await guest.db.institutions.count()).toBe(1);
  });

  it('offers the guest Android mirror when WebView data was evicted', async () => {
    const rows: NativeKvRow[] = [
      { tbl: 'institutions', rowKey: institution.id, payload: JSON.stringify(institution) },
    ];
    const backups = await readLegacyBackups(
      async () => [],
      true,
      async () => rows,
    );
    const guest = backups.find((item) => item.source === 'guest-sqlite');
    expect(guest).toBeDefined();
    expect(JSON.parse(guest!.json).institutions).toEqual([institution]);
    expect(rows).toHaveLength(1);
  });

  it('offers Android legacy rows separately, even when IndexedDB has different data', async () => {
    const old = new SunDatabase('sun');
    await old.institutions.put(institution);
    const sqliteInstitution = { ...institution, name: 'SQLite hospital' };
    const rows: NativeKvRow[] = [
      { tbl: 'institutions', rowKey: institution.id, payload: JSON.stringify(sqliteInstitution) },
      { tbl: 'trash', rowKey: '1', payload: JSON.stringify({ seq: 1, entity: 'guardias' }) },
    ];
    const reader = vi.fn(async () => structuredClone(rows));
    const backups = await readLegacyBackups(reader);
    expect(backups.map((backup) => backup.source)).toEqual(['indexeddb', 'sqlite']);
    expect(JSON.parse(backups[1]!.json).institutions[0].name).toBe('SQLite hospital');
    expect(JSON.parse(backups[1]!.json).legacy.trash).toHaveLength(1);
    expect(rows[0]?.payload).toContain('SQLite hospital');
    old.close();
  });

  it('still offers the IndexedDB copy when the Android mirror cannot be read', async () => {
    const old = new SunDatabase('sun');
    await old.institutions.put(institution);
    const copies = await readLegacyBackups(async () => {
      throw new Error('SQLite unavailable');
    });
    expect(copies).toHaveLength(1);
    expect(copies[0]?.nativeUnavailable).toBe(true);
    expect(JSON.parse(copies[0]!.json).institutions[0].name).toBe('Legacy hospital');
    old.close();
  });

  it('ignores malformed native rows and retains their original payload in the archive', async () => {
    const backups = await readLegacyBackups(async () => [
      { tbl: 'institutions', rowKey: 'broken', payload: '{' },
    ]);
    expect(backups).toHaveLength(1);
    expect(JSON.parse(backups[0]!.json).legacy.invalidRows).toHaveLength(1);
  });

  it('does not offer empty meta-only guest storage as a migration backup', async () => {
    const guest = openAccountStore(null);
    await guest.init();
    await guest.savePrefs({ theme: 'oscuro' });
    const backups = await readLegacyBackups(async () => [], true);
    expect(backups.find((b) => b.source === 'guest')).toBeUndefined();
  });
});
