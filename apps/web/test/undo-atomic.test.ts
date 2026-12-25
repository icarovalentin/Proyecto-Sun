import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import {
  GuardiaConflictError,
  LockedError,
  SunDatabase,
  UNDO_WINDOW_MS,
  UndoExpiredError,
} from '@sun/data';
import { SunStore } from '../src/data/store';
import { advanceSessionEpoch, isCurrentEpoch } from '../src/ui/sessionEpoch';
let count = 0;
const dbs: SunDatabase[] = [];
afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});
async function fixture() {
  const name = `undo-atomic-${++count}`;
  const db = new SunDatabase(name);
  const db2 = new SunDatabase(name);
  dbs.push(db, db2);
  const first = new SunStore({ db, nativeBridge: null });
  const second = new SunStore({ db: db2, nativeBridge: null });
  await first.refresh();
  const inst = await first.saveInstitution({
    name: 'Fake',
    color: '#123456',
    rates: {
      diurna: { semana: 10, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  const shift = await first.saveGuardia(inst.id, {
    date: '2026-12-03',
    start: '07:00',
    end: '19:00',
  });
  await second.refresh();
  return { first, second, shift, inst, db };
}
describe('transactional undo', () => {
  it('brings a removed institution back with the guardia, and never one without the other', async () => {
    const { first, inst, shift, db } = await fixture();
    await first.removeInstitution(inst.id);
    expect(first.getSnapshot().institutions).toEqual([]);
    expect(first.getSnapshot().deletedInstitutions).toEqual([
      { id: inst.id, name: 'Fake', color: '#123456' },
    ]);
    const deleted = first.getSnapshot().deletedGuardias.find((g) => g.id === shift.id)!;

    await expect(
      first.restoreGuardia(deleted, { ...deleted, note: 'other version' }),
    ).rejects.toBeInstanceOf(GuardiaConflictError);
    expect((await db.institutions.get(inst.id))?.deletedAt).toBeTruthy();

    await first.restoreGuardia(deleted, deleted);
    expect(first.getSnapshot().institutions.map((i) => i.id)).toEqual([inst.id]);
    expect(first.getSnapshot().deletedInstitutions).toEqual([]);
    expect(first.getSnapshot().guardias.map((g) => g.id)).toEqual([shift.id]);
    const queued = (await db.outbox.toArray()).slice(-2).map((o) => o.entity);
    expect(queued.sort()).toEqual(['guardias', 'institutions']);
  });
  it('does not overwrite a concurrent update after the UI captured a version', async () => {
    const { first, second, shift, db } = await fixture();
    const moved = await first.moveGuardia(shift.id, '2026-12-04');
    await second.refresh();
    await second.moveGuardia(shift.id, '2026-12-05');
    const n = await db.outbox.count();
    await expect(first.restoreGuardia(moved.before, moved.after)).rejects.toBeInstanceOf(
      GuardiaConflictError,
    );
    expect((await db.guardias.get(shift.id))?.date).toBe('2026-12-05');
    expect(await db.outbox.count()).toBe(n);
  });
  it('permits only one of two simultaneous undo attempts across database connections', async () => {
    const { first, second, shift, db } = await fixture();
    const moved = await first.moveGuardia(shift.id, '2026-12-04');
    const n = await db.outbox.count();
    const result = await Promise.allSettled([
      first.restoreGuardia(moved.before, moved.after),
      second.restoreGuardia(moved.before, moved.after),
    ]);
    expect(result.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(result.filter((x) => x.status === 'rejected')).toHaveLength(1);
    expect(await db.outbox.count()).toBe(n + 1);
  });
  it('issues delete offers with the shared undo window', async () => {
    const { first, shift } = await fixture();
    const startedAt = Date.now();
    const offer = await first.removeGuardiaForUndo(shift);
    const finishedAt = Date.now();
    expect(offer.expiresAt).toBeGreaterThanOrEqual(startedAt + UNDO_WINDOW_MS);
    expect(offer.expiresAt).toBeLessThanOrEqual(finishedAt + UNDO_WINDOW_MS);
  });
  it('refuses stale delete and expired or altered tombstone without writing', async () => {
    const { first, second, shift, db } = await fixture();
    await second.moveGuardia(shift.id, '2026-12-05');
    await expect(first.removeGuardiaForUndo(shift)).rejects.toBeInstanceOf(GuardiaConflictError);
    await first.refresh();
    const offer = await first.removeGuardiaForUndo(first.getSnapshot().guardias[0]!);
    const n = await db.outbox.count();
    await expect(
      first.restoreGuardia(offer.before, offer.deleted, Date.now() - 1),
    ).rejects.toBeInstanceOf(UndoExpiredError);
    expect(await db.outbox.count()).toBe(n);
    await db.guardias.put({ ...offer.deleted, note: 'new' });
    await expect(
      first.restoreGuardia(offer.before, offer.deleted, offer.expiresAt),
    ).rejects.toBeInstanceOf(GuardiaConflictError);
    expect((await db.guardias.get(shift.id))?.note).toBe('new');
  });
  it('rejects undo if the target or current batch became paid', async () => {
    const { first, shift } = await fixture();
    const moved = await first.moveGuardia(shift.id, '2026-11-03');
    await first.markBatchPaid(shift.institutionId, '2026-12', { paidOn: '2027-01-01' });
    await expect(first.restoreGuardia(moved.before, moved.after)).rejects.toBeInstanceOf(
      LockedError,
    );
  });
  it('invalidates A callbacks after A→B→A', () => {
    const a = { owner: 'A', generation: 0 };
    const b = advanceSessionEpoch(a, 'B');
    const again = advanceSessionEpoch(b, 'A');
    expect(isCurrentEpoch(again, a)).toBe(false);
    expect(isCurrentEpoch(again, again)).toBe(true);
  });
});
