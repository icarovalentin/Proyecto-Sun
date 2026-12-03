import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { MemoryRemote } from '../../../packages/data/test/memory-remote';

const dbs: SunDatabase[] = [];
function createStore(name: string) {
  const db = new SunDatabase(name);
  dbs.push(db);
  return new SunStore({ db, nativeBridge: null, clock: { now: () => '2026-12-05T12:00:00.000Z' } });
}
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('replace backup regression', () => {
  it('keeps the original records and pending queue when a backup has a missing key', async () => {
    const store = createStore('replace-invalid');
    await store.init();
    const inst = await store.saveInstitution({
      name: 'Before',
      color: '#0D9488',
      rates: {
        diurna: { semana: 1, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    });
    const backup = JSON.parse(await store.exportBackupJson());
    delete backup.institutions[0].id;
    const beforeQueue = await store.db.outbox.toArray();

    await expect(
      store.importBackupJson(JSON.stringify(backup), { replace: true }),
    ).rejects.toThrow();
    expect(await store.db.institutions.get(inst.id)).toEqual(inst);
    expect(await store.db.outbox.toArray()).toEqual(beforeQueue);
  });

  it('rolls back tombstones, imported rows, trash and queue after a mid-import failure', async () => {
    const store = createStore('replace-interruption');
    await store.init();
    const original = await store.saveInstitution({
      name: 'Before',
      color: '#0D9488',
      rates: {
        diurna: { semana: 1, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    });
    const backup = JSON.parse(await store.exportBackupJson());
    backup.institutions = [
      { ...original, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Imported' },
    ];
    const queue = await store.db.outbox.toArray();
    const save = store.repo.save.bind(store.repo);
    let calls = 0;
    vi.spyOn(store.repo, 'save').mockImplementation(async (...args) => {
      calls++;
      if (calls === 2) throw new Error('synthetic storage failure');
      return save(...args);
    });

    await expect(store.importBackupJson(JSON.stringify(backup), { replace: true })).rejects.toThrow(
      'synthetic storage failure',
    );
    expect(await store.db.institutions.toArray()).toEqual([original]);
    expect(await store.db.outbox.toArray()).toEqual(queue);
    expect(await store.db.trash.count()).toBe(0);
  });

  it('syncs an older backup version chosen to replace an existing newer record', async () => {
    const a = createStore('replace-old-version');
    await a.init();
    const original = await a.saveInstitution({
      name: 'Newer',
      color: '#0D9488',
      rates: {
        diurna: { semana: 1, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    });
    const remote = new MemoryRemote();
    await a.syncWithRemote(remote);
    const backup = JSON.parse(await a.exportBackupJson());
    backup.institutions[0].name = 'From backup';
    backup.institutions[0].updatedAt = '2026-12-01T00:00:00.000Z';
    await a.importBackupJson(JSON.stringify(backup), { replace: true });
    await a.syncWithRemote(remote);

    expect(remote.all('institutions').find((row) => row.id === original.id)?.name).toBe(
      'From backup',
    );
    expect((await a.db.trash.toArray()).some((item) => item.record.id === original.id)).toBe(true);
  });

  it('propagates omissions from a replacement as deletions to another device', async () => {
    const a = createStore('replace-device-a');
    const b = createStore('replace-device-b');
    await a.init();
    await b.init();
    const inst = await a.saveInstitution({
      name: 'Before',
      color: '#0D9488',
      rates: {
        diurna: { semana: 1, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    });
    const remote = new MemoryRemote();
    await a.syncWithRemote(remote);
    await b.syncWithRemote(remote);
    const backup = JSON.parse(await a.exportBackupJson());
    backup.institutions = [];
    await a.importBackupJson(JSON.stringify(backup), { replace: true });

    await a.syncWithRemote(remote);
    await b.syncWithRemote(remote);
    expect(remote.all('institutions').find((row) => row.id === inst.id)?.deletedAt).toBeTruthy();
    expect((await b.refresh()).institutions).toHaveLength(0);
  });
});
