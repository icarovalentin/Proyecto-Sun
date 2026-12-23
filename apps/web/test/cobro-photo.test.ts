import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore, ValidationException, isValidCobroPhoto } from '../src/data/store';

// V12-1: the receipt photo stays on the device (no outbox) and travels in the JSON backup.

const dbs: SunDatabase[] = [];
const NOW = '2026-12-16T12:00:00.000Z';

function createStore() {
  const db = new SunDatabase(`sun-photo-${crypto.randomUUID()}`);
  dbs.push(db);
  return new SunStore({
    db,
    clock: { now: () => NOW },
    nativeBridge: null,
    nowDate: () => new Date(NOW),
  });
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

const RATES = {
  diurna: { semana: 50_000, finde: 60_000, feriado: 80_000 },
  nocturna: { semana: 65_000, finde: 75_000, feriado: 90_000 },
};
const PHOTO = { dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', width: 1200, height: 1600 };

async function paidCobro(store: SunStore) {
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'Hospital Ficticio',
    color: '#0D9488',
    rates: RATES,
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.saveGuardia(inst.id, {
    date: '2026-11-03',
    start: '07:00',
    end: '19:00',
    holidayOverride: null,
  });
  return store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-02', amountReceived: null });
}

describe('V12-1 receipt photo', () => {
  it('saves, reads and removes the photo of a cobro, telling listeners', async () => {
    const store = createStore();
    const cobro = await paidCobro(store);
    const listener = vi.fn();
    store.subscribeCobroPhotos(listener);

    expect(await store.getCobroPhoto(cobro.id)).toBeNull();
    await store.saveCobroPhoto(cobro.id, PHOTO);
    expect(await store.getCobroPhoto(cobro.id)).toMatchObject({
      cobroId: cobro.id,
      ...PHOTO,
      createdAt: NOW,
    });
    await store.removeCobroPhoto(cobro.id);
    expect(await store.getCobroPhoto(cobro.id)).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('never queues the photo for sync', async () => {
    const store = createStore();
    const cobro = await paidCobro(store);
    const before = await store.db.outbox.count();
    await store.saveCobroPhoto(cobro.id, PHOTO);
    expect(await store.db.outbox.count()).toBe(before);
  });

  it('refuses anything that is not a reduced image', async () => {
    const store = createStore();
    const cobro = await paidCobro(store);
    await expect(
      store.saveCobroPhoto(cobro.id, { ...PHOTO, dataUrl: 'data:text/html;base64,PGI+' }),
    ).rejects.toBeInstanceOf(ValidationException);
    await expect(
      store.saveCobroPhoto(cobro.id, {
        ...PHOTO,
        dataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(4_000_001),
      }),
    ).rejects.toBeInstanceOf(ValidationException);
    expect(isValidCobroPhoto({ cobroId: 'x', ...PHOTO, createdAt: NOW })).toBe(true);
    expect(isValidCobroPhoto({ cobroId: '', ...PHOTO, createdAt: NOW })).toBe(false);
  });

  it('erases the photo together with the cobro when it is unmarked', async () => {
    const store = createStore();
    const cobro = await paidCobro(store);
    await store.saveCobroPhoto(cobro.id, PHOTO);
    await store.unmarkBatchPaid(cobro);
    expect(await store.getCobroPhoto(cobro.id)).toBeNull();
  });

  it('goes into the JSON backup and comes back on import', async () => {
    const source = createStore();
    const cobro = await paidCobro(source);
    await source.saveCobroPhoto(cobro.id, PHOTO);
    const json = await source.exportBackupJson();
    expect(JSON.parse(json).cobroPhotos).toHaveLength(1);

    const target = createStore();
    await target.refresh();
    await target.importBackupJson(json, { replace: true });
    expect(await target.getCobroPhoto(cobro.id)).toMatchObject(PHOTO);
  });

  it('keeps older backups without photos working and rejects a photo for a missing cobro', async () => {
    const source = createStore();
    const cobro = await paidCobro(source);
    const plain = await source.exportBackupJson();
    expect(JSON.parse(plain).cobroPhotos).toBeUndefined();

    const target = createStore();
    await target.refresh();
    await expect(target.importBackupJson(plain)).resolves.toMatchObject({ cobros: 1 });

    const bad = JSON.parse(plain);
    bad.cobroPhotos = [{ cobroId: 'no-such-cobro', ...PHOTO, createdAt: NOW }];
    const other = createStore();
    await other.refresh();
    await expect(other.importBackupJson(JSON.stringify(bad))).rejects.toBeInstanceOf(
      ValidationException,
    );
    expect(cobro.id).toBeTruthy();
  });

  it('drops the current receipt when an older backup is restored', async () => {
    const store = createStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Hospital Ficticio',
      color: '#0D9488',
      rates: RATES,
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, {
      date: '2026-11-03',
      start: '07:00',
      end: '19:00',
      holidayOverride: null,
    });
    const beforePaid = await store.exportBackupJson();
    const cobro = await store.markBatchPaid(inst.id, '2026-11', {
      paidOn: '2026-12-02',
      amountReceived: null,
    });
    const paidNoPhoto = await store.exportBackupJson();
    await store.saveCobroPhoto(cobro.id, PHOTO);
    const listener = vi.fn();
    store.subscribeCobroPhotos(listener);

    // The cobro itself did not exist yet: restoring takes it away and its receipt too.
    await store.importBackupJson(beforePaid, { replace: true });
    expect(await store.getCobroPhoto(cobro.id)).toBeNull();
    expect(listener).toHaveBeenCalled();

    // The cobro existed but had no receipt: a restore returns to exactly that.
    const again = createStore();
    await again.refresh();
    await again.importBackupJson(paidNoPhoto, { replace: true });
    await again.saveCobroPhoto(cobro.id, PHOTO);
    await again.importBackupJson(paidNoPhoto, { replace: true });
    expect(await again.getCobroPhoto(cobro.id)).toBeNull();
  });

  it('keeps a receipt on a merge import that does not touch its cobro', async () => {
    const store = createStore();
    const cobro = await paidCobro(store);
    const json = await store.exportBackupJson();
    await store.saveCobroPhoto(cobro.id, PHOTO);
    await store.importBackupJson(json);
    expect(await store.getCobroPhoto(cobro.id)).toMatchObject(PHOTO);
  });

  it('is cleared when the local data is wiped', async () => {
    const store = createStore();
    const cobro = await paidCobro(store);
    await store.saveCobroPhoto(cobro.id, PHOTO);
    await store.wipeLocalData();
    expect(await store.db.cobroPhotos.count()).toBe(0);
  });
});
