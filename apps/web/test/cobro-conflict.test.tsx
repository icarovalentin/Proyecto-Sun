// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_TIMES, type Cobro } from '@sun/core';
import {
  LocalRepository,
  SunDatabase,
  type Entity,
  type EntityMap,
  type RemoteStore,
} from '@sun/data';
import { MemoryRemote } from '../../../packages/data/test/memory-remote';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { PapeleraScreen } from '../src/screens/PapeleraScreen';
import { CobroConflictToast } from '../src/finanzas/CobroConflictToast';
import { markCobroConflictSeen, unseenCobroConflict } from '../src/finanzas/cobroConflict';

// F3-4 (drawing approved on 24/12): the same batch marked as paid on two devices without internet.
// The server keeps the newest payment; this device's payment waits in the Papelera, the app says
// so once, and the person can swap them or drop the card. A batch always keeps one payment.

const dbs: SunDatabase[] = [];

afterEach(async () => {
  cleanup();
  window.localStorage.clear();
  for (const db of dbs.splice(0)) await db.delete();
});

/** A server that answers the first pull with the given rows and confirms nothing on push. */
class OneShotRemote implements RemoteStore {
  constructor(private readonly rows: Partial<Record<Entity, unknown[]>>) {}
  async push(): Promise<void> {}
  async pull<E extends Entity>(entity: E, since: string | null) {
    const rows = (since ? [] : (this.rows[entity] ?? [])) as EntityMap[E][];
    return { rows, cursor: rows.length > 0 ? '1' : since };
  }
}

async function setup(later = '2026-12-22T13:41:00Z') {
  let now = '2026-12-22T12:00:00Z';
  const db = new SunDatabase(`sun-cobro-conflict-${dbs.length + 1}`);
  dbs.push(db);
  const store = new SunStore({ db, clock: { now: () => now }, nowDate: () => new Date(now) });
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'IPS Ingavi',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 500_000, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.saveGuardia(inst.id, { date: '2026-11-03', start: '07:00', end: '19:00' });
  // This device marks November as paid on the 20th...
  const mine = await store.markBatchPaid(inst.id, '2026-11', {
    paidOn: '2026-12-20',
    amountReceived: null,
    note: 'transferencia parcial',
  });
  // ...and the other device marked it later, on the 22nd, with another amount.
  const theirs: Cobro = {
    ...mine,
    id: '7a1d1c2e-0000-4000-8000-000000000001',
    paidOn: '2026-12-22',
    amountReceived: 450_000,
    note: '',
    createdAt: later,
    updatedAt: later,
  };
  const remote = new OneShotRemote({
    cobros: [{ ...mine, deletedAt: later, updatedAt: later }, theirs],
  });
  now = '2026-12-22T14:00:00Z';
  await store.syncWithRemote(remote);
  return { store, mine, theirs, setNow: (iso: string) => void (now = iso) };
}

describe('F3-4: payment set aside when the batch was marked on two devices', () => {
  it('keeps the other device payment and sets this one aside in the Papelera', async () => {
    const { store, mine, theirs } = await setup();
    const snap = store.getSnapshot();
    expect(snap.cobros.map((c) => c.id)).toEqual([theirs.id]);
    const found = snap.cobroConflicts;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ source: 'sync' });
    expect(found[0]!.kept.id).toBe(theirs.id);
    expect(found[0]!.lost.id).toBe(mine.id);
  });

  it('shows both payments side by side with the differences in amber', async () => {
    const { store } = await setup();
    const { container } = render(
      <SunProvider store={store}>
        <PapeleraScreen onBack={() => {}} />
      </SunProvider>,
    );
    expect(
      await screen.findByText('Marcaste este lote como cobrado en dos dispositivos'),
    ).toBeInTheDocument();
    expect(screen.getByText('QUEDÓ ESTE')).toBeInTheDocument();
    expect(screen.getByText('COBRO GUARDADO EN LA PAPELERA')).toBeInTheDocument();
    const marks = [...container.querySelectorAll('[data-changed="true"]')].map(
      (el) => el.textContent,
    );
    expect(marks).toContain('22 dic');
    expect(marks).toContain('20 dic');
    expect(marks).toContain('Nota: “transferencia parcial”');
    expect(marks.filter((m) => m?.includes('₲'))).toHaveLength(2);
    expect(screen.getByText('Marcado en ámbar: lo que es distinto entre los dos cobros.'));
  });

  it('"Usar este cobro" swaps them, and "Descartar" drops the card; one payment per batch', async () => {
    const { store, mine, theirs, setNow } = await setup();
    render(
      <SunProvider store={store}>
        <PapeleraScreen onBack={() => {}} />
      </SunProvider>,
    );
    setNow('2026-12-22T15:00:00Z');
    fireEvent.click(await screen.findByRole('button', { name: 'Usar este cobro' }));
    // The swap writes to IndexedDB, which settles after the click's own task.
    await waitFor(() => expect(store.getSnapshot().cobros[0]?.id).not.toBe(theirs.id));
    let snap = store.getSnapshot();
    // The chosen payment comes back as a new payment with the same date, amount and note.
    expect(snap.cobros).toHaveLength(1);
    const chosen = snap.cobros[0]!;
    expect(chosen).toMatchObject({
      paidOn: mine.paidOn,
      amountReceived: mine.amountReceived,
      note: mine.note,
      deletedAt: null,
    });
    expect(chosen.id).not.toBe(mine.id);
    expect(snap.cobros[0]!.deletedAt).toBeNull();
    const swapped = snap.cobroConflicts;
    expect(swapped).toHaveLength(1);
    expect(swapped[0]).toMatchObject({ source: 'swap' });
    expect(swapped[0]!.lost.id).toBe(theirs.id);
    // Created after the removal of the other: the server keeps it, and no device reads it as a
    // replaced payment.
    const removed = await store.db.cobros.get(theirs.id);
    expect(Date.parse(chosen.createdAt)).toBeGreaterThan(Date.parse(removed!.deletedAt!));

    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await waitFor(() =>
      expect(store.getSnapshot().conflicts.filter((c) => c.entity === 'cobros')).toHaveLength(0),
    );
    snap = store.getSnapshot();
    expect(snap.cobros.map((c) => c.id)).toEqual([chosen.id]);
    expect(snap.cobroConflicts).toHaveLength(0);
    await waitFor(() =>
      expect(screen.queryByText('Marcaste este lote como cobrado en dos dispositivos')).toBeNull(),
    );
  });

  it('a swap cut off in the middle leaves the batch as it was, with the card still there', async () => {
    const { store, mine, theirs } = await setup();
    const snap = store.getSnapshot();
    const [conflict] = snap.cobroConflicts;
    const save = LocalRepository.prototype.save;
    const spy = vi.spyOn(LocalRepository.prototype, 'save').mockImplementation(function (
      this: LocalRepository,
      ...args: Parameters<LocalRepository['save']>
    ) {
      const [entity, record] = args;
      // The app stops right when the chosen payment would be written.
      if (entity === 'cobros' && !record.deletedAt) return Promise.reject(new Error('cut off'));
      return save.apply(this, args) as never;
    } as never);
    try {
      await expect(store.resolveConflict(conflict!.seq, true)).rejects.toThrow('cut off');
    } finally {
      spy.mockRestore();
    }
    const after = await store.refresh();
    expect(after.cobros.map((c) => c.id)).toEqual([theirs.id]);
    const still = after.cobroConflicts;
    expect(still).toHaveLength(1);
    expect(still[0]!.lost.id).toBe(mine.id);
  });

  it('Robin: a write that fails during the swap keeps the active payment', async () => {
    const { store, theirs } = await setup();
    const seq = store.getSnapshot().conflicts.find((x) => x.entity === 'cobros')!.seq!;
    // Robin's test put the hook on 'updating' for the set-aside payment; the swap now creates a
    // new payment instead, so the same failure is the creating write.
    store.db.cobros.hook('creating', () => {
      throw new Error('write interrupted');
    });
    await expect(store.resolveConflict(seq, true)).rejects.toThrow('write interrupted');
    const active = (await store.db.cobros.toArray()).filter((x) => !x.deletedAt);
    expect(active.map((x) => x.id)).toEqual([theirs.id]);
  });

  it('says so once, with Ver opening the Papelera', async () => {
    const { store } = await setup();
    const owner = 'test:guest';
    const viewed: number[] = [];
    const view = () => (
      <SunProvider store={store}>
        <CobroConflictToast owner={owner} onView={(c) => viewed.push(c.seq)} />
      </SunProvider>
    );
    const first = render(view());
    expect(
      await screen.findByText(/como cobrado en dos dispositivos\. Quedó el más nuevo/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(viewed).toHaveLength(1);
    first.unmount();

    render(view());
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'Ver' })).toBeNull();
  });

  it('does not repeat the notice for a swap the person made', async () => {
    const { store } = await setup();
    const owner = 'test:swap';
    const snap = store.getSnapshot();
    const [conflict] = snap.cobroConflicts;
    markCobroConflictSeen(owner, conflict!.seq);
    await store.resolveConflict(conflict!.seq, true);
    const after = store.getSnapshot();
    expect(unseenCobroConflict(after.cobroConflicts, owner)).toBeNull();
  });

  it('forgets the set-aside payment when the batch is unmarked', async () => {
    const { store } = await setup();
    const [active] = store.getSnapshot().cobros;
    await store.unmarkBatchPaid(active!);
    const snap = store.getSnapshot();
    expect(snap.cobros).toHaveLength(0);
    expect(snap.conflicts.filter((c) => c.entity === 'cobros')).toHaveLength(0);
  });

  it('Robin: swapping back and forth moves the receipt photo instead of copying it', async () => {
    const { store, mine, theirs, setNow } = await setup();
    const photo = (cobroId: string) => ({
      cobroId,
      dataUrl: 'data:image/jpeg;base64,AA==',
      width: 1,
      height: 1,
      createdAt: '2026-12-22T12:00:00Z',
    });
    await store.db.cobroPhotos.bulkPut([photo(mine.id), photo(theirs.id)]);
    for (const [i, at] of ['15:00', '15:01', '15:02'].entries()) {
      setNow(`2026-12-22T${at}:00Z`);
      const [card] = store.getSnapshot().cobroConflicts;
      expect(card, `swap ${i + 1}`).toBeDefined();
      await store.resolveConflict(card!.seq, true);
      const [active] = store.getSnapshot().cobros;
      expect(await store.db.cobroPhotos.count()).toBe(2);
      expect(await store.db.cobroPhotos.get(active!.id)).toBeDefined();
    }
    // Descartar drops the set-aside payment's photo with it.
    const [card] = store.getSnapshot().cobroConflicts;
    await store.resolveConflict(card!.seq, false);
    expect(await store.db.cobroPhotos.count()).toBe(1);
  });

  it.each([
    ['ahead', 5 * 60_000],
    ['behind', -5 * 60_000],
  ])(
    'Robin: with the other device clock %s by five minutes, "Usar este cobro" holds after syncing',
    async (_label, skew) => {
      const remote = new MemoryRemote();
      let phoneNow = Date.parse('2026-12-22T12:00:00Z');
      const device = (offset: number) => {
        const db = new SunDatabase(`sun-cobro-clock-${dbs.length + 1}`);
        dbs.push(db);
        const now = () => new Date(phoneNow + offset);
        return new SunStore({ db, clock: { now: () => now().toISOString() }, nowDate: now });
      };
      const phone = device(0);
      const web = device(skew);
      await phone.refresh();
      await web.refresh();
      const inst = await phone.saveInstitution({
        name: 'IPS Ingavi',
        color: '#0F9D8A',
        rates: {
          diurna: { semana: 500_000, finde: null, feriado: null },
          nocturna: { semana: null, finde: null, feriado: null },
        },
        times: DEFAULT_TIMES,
        diaPago: 10,
      });
      await phone.syncWithRemote(remote);
      await web.syncWithRemote(remote);
      // Both mark November as paid without internet, 30 seconds apart by the phone's clock.
      await phone.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-20', note: 'phone' });
      phoneNow += 30_000;
      await web.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-22', note: 'web' });
      for (const side of [web, phone, web, phone]) await side.syncWithRemote(remote);

      const loser = phone.getSnapshot().cobroConflicts.length ? phone : web;
      const other = loser === phone ? web : phone;
      const [card] = loser.getSnapshot().cobroConflicts;
      expect(card).toBeDefined();
      expect(other.getSnapshot().cobroConflicts).toHaveLength(0);
      phoneNow += 30_000;
      await loser.resolveConflict(card!.seq, true);
      for (const side of [loser, other, loser, other]) await side.syncWithRemote(remote);

      for (const side of [phone, web]) {
        const snap = side.getSnapshot();
        expect(snap.cobros.map((c) => c.note)).toEqual([card!.lost.note]);
        expect(snap.cobroConflicts.filter((c) => c.source === 'sync')).toHaveLength(0);
      }
    },
  );

  describe("Robin's tests (third review)", () => {
    const pic = { dataUrl: 'data:image/jpeg;base64,YWJj', width: 2, height: 2 };
    const swap = (store: SunStore) =>
      store.resolveConflict(store.getSnapshot().cobroConflicts[0]!.seq, true);

    it('Robin: two receipts, three swaps', async () => {
      const { store, mine, theirs, setNow } = await setup();
      const other = { ...pic, dataUrl: 'data:image/jpeg;base64,ZGVm' };
      await store.saveCobroPhoto(mine.id, pic);
      await store.saveCobroPhoto(theirs.id, other);
      const counts: number[] = [];
      for (let i = 0; i < 3; i++) {
        setNow(new Date(Date.parse('2026-12-22T14:00:00Z') + i * 60_000).toISOString());
        await swap(store);
        expect(await store.getCobroPhoto(store.getSnapshot().cobros[0]!.id)).toMatchObject(
          i === 1 ? other : pic,
        );
        expect(JSON.parse(await store.exportBackupJson()).cobroPhotos).toHaveLength(1);
        counts.push(await store.db.cobroPhotos.count());
      }
      expect(counts).toEqual([2, 2, 2]);
    });

    it.each([-60, 0, 60])('Robin: remote clock difference %i seconds', async (seconds) => {
      const { store, mine, theirs } = await setup(
        new Date(Date.parse('2026-12-22T14:00:00Z') + seconds * 1000).toISOString(),
      );
      const remote = new MemoryRemote();
      remote.seed('cobros', theirs);
      remote.seed('cobros', (await store.db.cobros.get(mine.id))!);
      await swap(store);
      const chosen = store.getSnapshot().cobros[0]!;
      await store.syncWithRemote(remote);
      expect(store.getSnapshot().cobros.map((x) => x.id)).toEqual([chosen.id]);
    });
  });
  describe("Robin's tests (fourth review)", () => {
    it.each([0, 60])('unmark after swap with skew %i', async (seconds) => {
      const { store, mine, theirs, setNow } = await setup(
        new Date(Date.parse('2026-12-22T14:00:00Z') + seconds * 1000).toISOString(),
      );
      const remote = new MemoryRemote();
      remote.seed('cobros', theirs);
      remote.seed('cobros', (await store.db.cobros.get(mine.id))!);
      await store.saveCobroPhoto(mine.id, {
        dataUrl: 'data:image/jpeg;base64,YWJj',
        width: 2,
        height: 2,
      });
      await store.resolveConflict(store.getSnapshot().cobroConflicts[0]!.seq, true);
      await store.syncWithRemote(remote);
      const chosen = store.getSnapshot().cobros[0]!;
      expect(await store.getCobroPhoto(chosen.id)).toBeTruthy();
      setNow('2026-12-22T14:00:15Z');
      await store.unmarkBatchPaid(chosen);
      expect(store.getSnapshot().cobros).toHaveLength(0);
      await store.syncWithRemote(remote);
      expect(store.getSnapshot().cobros).toHaveLength(0);
      expect(remote.all('cobros').filter((c) => !c.deletedAt)).toHaveLength(0);
      // Fifth review: marking again right after, with this clock still behind.
      setNow('2026-12-22T14:00:30Z');
      const fresh = await store.markBatchPaid(mine.institutionId, mine.period, {
        paidOn: '2026-12-22',
        amountReceived: 310_000,
      });
      expect(store.getSnapshot().cobros[0]?.id).toBe(fresh.id);
      await store.syncWithRemote(remote);
      expect(store.getSnapshot().cobros.map((c) => c.id)).toEqual([fresh.id]);
      expect(
        remote
          .all('cobros')
          .filter((c) => !c.deletedAt)
          .map((c) => c.id),
      ).toEqual([fresh.id]);
      // The date the person entered stays as entered.
      expect(store.getSnapshot().cobros[0]?.paidOn).toBe('2026-12-22');
    });
  });

  describe('two devices with clocks apart: mark, swap, unmark, mark, edit, remove', () => {
    async function device(name: string, offsetSeconds: number) {
      let base = Date.parse('2026-12-22T14:00:00Z');
      const now = () => new Date(base + offsetSeconds * 1000).toISOString();
      const db = new SunDatabase(`sun-two-devices-${name}-${dbs.length + 1}`);
      dbs.push(db);
      const store = new SunStore({ db, clock: { now }, nowDate: () => new Date(now()) });
      await store.refresh();
      return { store, advance: (seconds: number) => void (base += seconds * 1000) };
    }
    const active = (remote: MemoryRemote) => remote.all('cobros').filter((c) => !c.deletedAt);

    it.each([-300, -60, 0, 60, 300])('other device %i seconds apart', async (offset) => {
      const remote = new MemoryRemote();
      const a = await device('a', 0);
      const b = await device('b', offset);
      const both = async (seconds: number) => {
        a.advance(seconds);
        b.advance(seconds);
      };
      const sync = async (first: typeof a, second: typeof a) => {
        await first.store.syncWithRemote(remote);
        await second.store.syncWithRemote(remote);
        await first.store.syncWithRemote(remote);
      };
      const inst = await a.store.saveInstitution({
        name: 'IPS Ingavi',
        color: '#0F9D8A',
        rates: {
          diurna: { semana: 500_000, finde: null, feriado: null },
          nocturna: { semana: null, finde: null, feriado: null },
        },
        times: DEFAULT_TIMES,
        diaPago: 10,
      });
      await a.store.saveGuardia(inst.id, { date: '2026-11-03', start: '07:00', end: '19:00' });
      await sync(a, b);

      // Both mark November without internet, then sync: one payment stays, the other waits.
      await a.store.markBatchPaid(inst.id, '2026-11', {
        paidOn: '2026-12-20',
        amountReceived: 300_000,
      });
      await b.store.markBatchPaid(inst.id, '2026-11', {
        paidOn: '2026-12-21',
        amountReceived: 400_000,
      });
      await sync(a, b);
      expect(active(remote)).toHaveLength(1);
      const loser = [a, b].find((d) => d.store.getSnapshot().cobroConflicts.length > 0)!;
      expect(loser).toBeDefined();

      // The device whose payment waits swaps it in.
      await both(15);
      await loser.store.resolveConflict(loser.store.getSnapshot().cobroConflicts[0]!.seq, true);
      const swapped = loser.store.getSnapshot().cobros[0]!;
      await sync(loser, loser === a ? b : a);
      for (const d of [a, b])
        expect(d.store.getSnapshot().cobros.map((c) => c.id)).toEqual([swapped.id]);
      expect(active(remote).map((c) => c.id)).toEqual([swapped.id]);

      // The other device unmarks it.
      await both(15);
      const other = loser === a ? b : a;
      await other.store.unmarkBatchPaid(other.store.getSnapshot().cobros[0]!);
      await sync(other, loser);
      for (const d of [a, b]) expect(d.store.getSnapshot().cobros).toHaveLength(0);
      expect(active(remote)).toHaveLength(0);

      // Device A marks again.
      await both(15);
      const fresh = await a.store.markBatchPaid(inst.id, '2026-11', {
        paidOn: '2026-12-23',
        amountReceived: 310_000,
      });
      await sync(a, b);
      for (const d of [a, b])
        expect(d.store.getSnapshot().cobros.map((c) => c.id)).toEqual([fresh.id]);
      expect(active(remote).map((c) => c.id)).toEqual([fresh.id]);

      // Device B edits the amount.
      await both(15);
      await b.store.markBatchPaid(inst.id, '2026-11', {
        paidOn: '2026-12-23',
        amountReceived: 320_000,
      });
      await sync(b, a);
      for (const d of [a, b]) {
        expect(d.store.getSnapshot().cobros.map((c) => [c.id, c.amountReceived, c.paidOn])).toEqual(
          [[fresh.id, 320_000, '2026-12-23']],
        );
      }

      // Device A removes it.
      await both(15);
      await a.store.unmarkBatchPaid(a.store.getSnapshot().cobros[0]!);
      await sync(a, b);
      for (const d of [a, b]) expect(d.store.getSnapshot().cobros).toHaveLength(0);
      expect(active(remote)).toHaveLength(0);
    });
  });
});
