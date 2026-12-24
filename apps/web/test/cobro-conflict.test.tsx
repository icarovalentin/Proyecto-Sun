// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_TIMES, type Cobro } from '@sun/core';
import { SunDatabase, type Entity, type EntityMap, type RemoteStore } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { PapeleraScreen } from '../src/screens/PapeleraScreen';
import { CobroConflictToast } from '../src/finanzas/CobroConflictToast';
import {
  cobroConflicts,
  markCobroConflictSeen,
  unseenCobroConflict,
} from '../src/finanzas/cobroConflict';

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

async function setup() {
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
  const later = '2026-12-22T13:41:00Z';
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
    const found = cobroConflicts(snap.conflicts, snap.cobros);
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
    await waitFor(() => expect(store.getSnapshot().cobros.map((c) => c.id)).toEqual([mine.id]));
    let snap = store.getSnapshot();
    expect(snap.cobros[0]!.deletedAt).toBeNull();
    const swapped = cobroConflicts(snap.conflicts, snap.cobros);
    expect(swapped).toHaveLength(1);
    expect(swapped[0]).toMatchObject({ source: 'swap' });
    expect(swapped[0]!.lost.id).toBe(theirs.id);
    // The chosen payment is newer than the removal of the other, so the server keeps it.
    const removed = await store.db.cobros.get(theirs.id);
    expect(Date.parse(snap.cobros[0]!.updatedAt)).toBeGreaterThan(Date.parse(removed!.updatedAt));

    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await waitFor(() =>
      expect(store.getSnapshot().conflicts.filter((c) => c.entity === 'cobros')).toHaveLength(0),
    );
    snap = store.getSnapshot();
    expect(snap.cobros.map((c) => c.id)).toEqual([mine.id]);
    expect(cobroConflicts(snap.conflicts, snap.cobros)).toHaveLength(0);
    await waitFor(() =>
      expect(screen.queryByText('Marcaste este lote como cobrado en dos dispositivos')).toBeNull(),
    );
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
    const [conflict] = cobroConflicts(snap.conflicts, snap.cobros);
    markCobroConflictSeen(owner, conflict!.seq);
    await store.resolveConflict(conflict!.seq, true);
    const after = store.getSnapshot();
    expect(unseenCobroConflict(cobroConflicts(after.conflicts, after.cobros), owner)).toBeNull();
  });

  it('forgets the set-aside payment when the batch is unmarked', async () => {
    const { store } = await setup();
    const [active] = store.getSnapshot().cobros;
    await store.unmarkBatchPaid(active!);
    const snap = store.getSnapshot();
    expect(snap.cobros).toHaveLength(0);
    expect(snap.conflicts.filter((c) => c.entity === 'cobros')).toHaveLength(0);
  });
});
