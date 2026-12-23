import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase, syncOnce, type RemoteStore } from '@sun/data';
import { SunStore, ValidationException } from '../src/data/store';

// V2-3 (approved drawing): a batch takes several payments; it closes when they reach the total
// or when the person says no more will come. Sync leaves them out until the table exists.

const dbs: SunDatabase[] = [];
const NOW = '2026-12-20T12:00:00.000Z';

afterEach(async () => {
  vi.restoreAllMocks();
  for (const db of dbs.splice(0)) await db.delete();
});

async function setup() {
  const db = new SunDatabase(`sun-pagos-${crypto.randomUUID()}`);
  dbs.push(db);
  const store = new SunStore({
    db,
    clock: { now: () => NOW },
    nativeBridge: null,
    nowDate: () => new Date(NOW),
  });
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'IPS Ingavi',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: 60_000, feriado: 80_000 },
      nocturna: { semana: 65_000, finde: 75_000, feriado: 90_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.saveGuardia(inst.id, { date: '2026-11-03', start: '07:00', end: '19:00' });
  const batch = () => store.getSnapshot().batches.find((b) => b.institutionId === inst.id)!;
  return { db, store, inst, batch };
}

describe('V2-3 partial payments', () => {
  it('keeps the batch open, and its guardias editable, after a partial payment', async () => {
    const { store, inst, batch } = await setup();
    const total = batch().total;
    const { cobro } = await store.addBatchPayment(inst.id, '2026-11', {
      paidOn: '2026-12-02',
      amount: 200_000,
    });
    expect(cobro).toBeNull();
    expect(batch()).toMatchObject({ paidSoFar: 200_000, cobro: null });
    expect(batch().status).not.toBe('cobrado');
    expect(total - batch().paidSoFar).toBe(total - 200_000);
  });

  it('closes the batch by itself when the payments reach the total', async () => {
    const { store, inst, batch } = await setup();
    const total = batch().total;
    await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
    const { cobro } = await store.addBatchPayment(inst.id, '2026-11', {
      paidOn: '2026-12-16',
      amount: total - 200_000,
    });
    expect(cobro).toMatchObject({ paidOn: '2026-12-16', amountReceived: null });
    expect(batch().status).toBe('cobrado');
  });

  it('closes short when no more will come, noting what was received', async () => {
    const { store, inst, batch } = await setup();
    await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
    const { cobro } = await store.addBatchPayment(
      inst.id,
      '2026-11',
      { paidOn: '2026-12-16', amount: 100_000 },
      { close: true },
    );
    expect(cobro).toMatchObject({ amountReceived: 300_000 });
    expect(batch()).toMatchObject({ status: 'cobrado', received: 300_000, paidSoFar: 300_000 });
  });

  it('refuses a payment on a closed batch or of zero, and removes one on an open batch', async () => {
    const { store, inst, batch } = await setup();
    await expect(
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 0 }),
    ).rejects.toBeInstanceOf(ValidationException);
    const { pago } = await store.addBatchPayment(inst.id, '2026-11', {
      paidOn: '2026-12-02',
      amount: 1,
    });
    await store.removeBatchPayment(pago);
    expect(batch().paidSoFar).toBe(0);
    await store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-03' });
    await expect(
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-04', amount: 1 }),
    ).rejects.toBeInstanceOf(ValidationException);
  });

  it('refuses a payment above what is left, so the payments never pass the total', async () => {
    const { store, inst, batch } = await setup();
    const total = batch().total;
    await expect(
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: total + 1 }),
    ).rejects.toMatchObject({ errors: ['error.cobro.amountOverRemaining'] });
    await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
    await expect(
      store.addBatchPayment(inst.id, '2026-11', {
        paidOn: '2026-12-03',
        amount: total - 200_000 + 1,
      }),
    ).rejects.toMatchObject({ errors: ['error.cobro.amountOverRemaining'] });
    await expect(
      store.addBatchPayment(inst.id, '2026-10', { paidOn: '2026-12-03', amount: 1 }),
    ).rejects.toMatchObject({ errors: ['error.cobro.amountOverRemaining'] });
    expect(batch().paidSoFar).toBe(200_000);
  });

  it('saves a double tap once: the second payment of the full total is refused', async () => {
    const { db, store, inst, batch } = await setup();
    const total = batch().total;
    const results = await Promise.allSettled([
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: total }),
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: total }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const live = (await db.pagos.toArray()).filter((p) => !p.deletedAt);
    expect(live).toHaveLength(1);
    expect((await db.cobros.toArray()).filter((c) => !c.deletedAt)).toHaveLength(1);
    expect(batch()).toMatchObject({ status: 'cobrado', paidSoFar: total });
  });

  it('never passes the total when two windows save at the same time', async () => {
    const { db, store, inst, batch } = await setup();
    const total = batch().total;
    // A second store on the same database stands for a second tab: its queue is its own,
    // so only the check inside the write transaction keeps the sum right.
    const other = new SunStore({
      db,
      clock: { now: () => NOW },
      nativeBridge: null,
      nowDate: () => new Date(NOW),
    });
    await other.refresh();
    const amount = total - 100_000;
    const results = await Promise.allSettled([
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount }),
      other.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason).toBeInstanceOf(ValidationException);
    const live = (await db.pagos.toArray()).filter((p) => !p.deletedAt);
    expect(live.reduce((sum, p) => sum + p.amount, 0)).toBe(amount);
    await store.refresh();
    expect(batch().paidSoFar).toBe(amount);
  });

  it('adds nothing when the same save is retried after an unclear failure', async () => {
    const { db, store, inst, batch } = await setup();
    const total = batch().total;
    const draft = { paidOn: '2026-12-02', amount: 200_000, requestId: 'save-1' };
    const first = await store.addBatchPayment(inst.id, '2026-11', draft);
    const again = await store.addBatchPayment(inst.id, '2026-11', draft);
    expect(again.pago.id).toBe(first.pago.id);
    expect((await db.pagos.toArray()).filter((p) => !p.deletedAt)).toHaveLength(1);
    expect(batch().paidSoFar).toBe(200_000);
    // A retry of the save that closed the batch returns that cobro, not "already paid".
    const close = { paidOn: '2026-12-16', amount: total - 200_000, requestId: 'save-2' };
    const closed = await store.addBatchPayment(inst.id, '2026-11', close);
    const retried = await store.addBatchPayment(inst.id, '2026-11', close);
    expect(retried.cobro?.id).toBe(closed.cobro?.id);
    expect(batch()).toMatchObject({ status: 'cobrado', paidSoFar: total });
  });

  it('refuses, and keeps one payment, when a retried save comes back with another amount', async () => {
    const { db, store, inst, batch } = await setup();
    await store.addBatchPayment(inst.id, '2026-11', {
      paidOn: '2026-12-02',
      amount: 200_000,
      requestId: 'save-1',
    });
    await expect(
      store.addBatchPayment(inst.id, '2026-11', {
        paidOn: '2026-12-02',
        amount: 250_000,
        requestId: 'save-1',
      }),
    ).rejects.toMatchObject({ errors: ['error.cobro.savedBefore'] });
    await expect(
      store.addBatchPayment(
        inst.id,
        '2026-11',
        { paidOn: '2026-12-02', amount: 200_000, requestId: 'save-1' },
        { close: true },
      ),
    ).rejects.toMatchObject({ errors: ['error.cobro.savedBefore'] });
    const live = (await db.pagos.toArray()).filter((p) => !p.deletedAt);
    expect(live).toHaveLength(1);
    expect(live[0]!.amount).toBe(200_000);
    expect(batch()).toMatchObject({ paidSoFar: 200_000, cobro: null });
  });

  it('keeps no payment behind when closing the batch fails', async () => {
    const { db, store, inst, batch } = await setup();
    const total = batch().total;
    vi.spyOn(store.repo, 'saveCobroWithHolidayCheck').mockRejectedValueOnce(new Error('boom'));
    await expect(
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: total }),
    ).rejects.toThrow('boom');
    expect((await db.pagos.toArray()).filter((p) => !p.deletedAt)).toHaveLength(0);
    await store.refresh();
    expect(batch()).toMatchObject({ paidSoFar: 0, cobro: null });
  });

  it('reports a failed read of the payments instead of showing the batch as unpaid', async () => {
    const { store, inst } = await setup();
    await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
    const list = store.repo.list.bind(store.repo);
    vi.spyOn(store.repo, 'list').mockImplementation((entity, opts) =>
      entity === 'pagos' ? Promise.reject(new Error('read failed')) : list(entity, opts),
    );
    await expect(store.refresh()).rejects.toThrow('read failed');
  });

  it('reopens the batch whole when a cobro closed by payments is unmarked', async () => {
    const { store, inst, batch } = await setup();
    const total = batch().total;
    await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
    const { cobro } = await store.addBatchPayment(inst.id, '2026-11', {
      paidOn: '2026-12-16',
      amount: total - 200_000,
    });
    await store.unmarkBatchPaid(cobro!);
    expect(batch()).toMatchObject({ cobro: null, paidSoFar: 0, pagos: [] });
    expect(batch().status).not.toBe('cobrado');
  });

  it('keeps the unmarked payments as soft deletions, so the removal syncs', async () => {
    const { db, store, inst, batch } = await setup();
    const total = batch().total;
    await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
    const { cobro } = await store.addBatchPayment(inst.id, '2026-11', {
      paidOn: '2026-12-16',
      amount: total - 200_000,
    });
    await store.unmarkBatchPaid(cobro!);
    const all = await db.pagos.toArray();
    expect(all).toHaveLength(2);
    expect(all.every((p) => p.deletedAt !== null)).toBe(true);
  });

  it('drops partial payments that an older backup does not have when it is restored', async () => {
    const { store, inst, batch } = await setup();
    const older = await store.exportBackupJson();
    await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
    await store.importBackupJson(older, { replace: true });
    expect(batch().paidSoFar).toBe(0);
  });

  it('travels in the JSON backup', async () => {
    const source = await setup();
    await source.store.addBatchPayment(source.inst.id, '2026-11', {
      paidOn: '2026-12-02',
      amount: 200_000,
    });
    const json = await source.store.exportBackupJson();
    expect(JSON.parse(json).pagos).toHaveLength(1);
    const target = await setup();
    await target.store.importBackupJson(json, { replace: true });
    const b = target.store.getSnapshot().batches.find((x) => x.institutionId === source.inst.id)!;
    expect(b.paidSoFar).toBe(200_000);
  });

  it('leaves partial payments out of sync until the table exists', async () => {
    const { db, store, inst } = await setup();
    await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
    const pushed: string[] = [];
    const pulled: string[] = [];
    const remote: RemoteStore = {
      push: async (entity, rows) => {
        pushed.push(entity);
        return rows;
      },
      pull: async (entity) => {
        pulled.push(entity);
        return { rows: [], cursor: null };
      },
    };
    await syncOnce(db, remote);
    expect(pushed).not.toContain('pagos');
    expect(pulled).not.toContain('pagos');
    expect(
      await db.outbox.where('[entity+id]').between(['pagos', ''], ['pagos', '\uffff']).count(),
    ).toBe(1);

    await syncOnce(db, remote, undefined, { enabled: ['pagos'] });
    expect(pushed).toContain('pagos');
    expect(pulled).toContain('pagos');
  });
});
