import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';

it('stale refresh does not republish older state after a completed restore', async () => {
  const db = new SunDatabase('qa-race-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null });
  try {
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Ficticia',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const shift = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });
    await store.removeGuardia(shift.id);
    const tombstone = store.getSnapshot().deletedGuardias[0]!;

    let unblock!: () => void;
    let captured!: () => void;
    const gate = new Promise<void>((r) => (unblock = r));
    const ready = new Promise<void>((r) => (captured = r));
    const repo = (store as unknown as { repo: import('@sun/data').LocalRepository }).repo;
    const list = repo.list.bind(repo);
    let delay = true;
    const spy = vi
      .spyOn(repo, 'list')
      .mockImplementation(
        async (kind: Parameters<typeof list>[0], opts?: { includeDeleted?: boolean }) => {
          const rows = await list(kind, opts);
          if (kind === 'guardias' && delay) {
            delay = false;
            captured();
            await gate;
          }
          return rows;
        },
      );

    const stale = store.refresh();
    await ready;
    await store.restoreGuardia(tombstone, tombstone);
    expect(store.getSnapshot().guardias.some((g) => g.id === shift.id)).toBe(true);
    unblock();
    await stale;

    expect((await db.guardias.get(shift.id))?.deletedAt).toBe(null);
    expect(store.getSnapshot().guardias.some((g) => g.id === shift.id)).toBe(true);
    expect(store.getSnapshot().deletedGuardias.some((g) => g.id === shift.id)).toBe(false);
    spy.mockRestore();
  } finally {
    await db.delete();
  }
});
