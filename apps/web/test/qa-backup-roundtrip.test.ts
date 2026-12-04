import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore, ValidationException } from '../src/data/store';

const dbs: SunDatabase[] = [];
const clock = { now: () => '2026-12-04T12:00:00.000Z' };
function make() {
  const db = new SunDatabase(`sun-qa-backup-${crypto.randomUUID()}`);
  dbs.push(db);
  return new SunStore({
    db,
    clock,
    nativeBridge: null,
    nowDate: () => new Date('2026-12-04T12:00:00Z'),
  });
}
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});
it('round trips fictitious institutions, paid and unpaid shifts, money and tombstones', async () => {
  const a = make();
  await a.refresh();
  const rates = {
    diurna: { semana: 100, finde: 100, feriado: 100 },
    nocturna: { semana: 200, finde: 200, feriado: 200 },
  };
  const first = await a.saveInstitution({
    name: 'Ficticia A',
    color: '#123456',
    rates,
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  const second = await a.saveInstitution({
    name: 'Ficticia B',
    color: '#654321',
    rates,
    times: DEFAULT_TIMES,
    diaPago: 15,
  });
  await a.saveGuardia(first.id, {
    date: '2026-12-01',
    start: '07:00',
    end: '19:00',
    bonificacion: 100,
  });
  await a.saveGuardia(first.id, { date: '2026-12-02', start: '19:00', end: '07:00', amount: 2000 });
  const gone = await a.saveGuardia(second.id, { date: '2026-12-03', start: '07:00', end: '19:00' });
  await a.removeGuardia(gone.id);
  await a.saveGuardia(second.id, { date: '2026-12-04', start: '07:00', end: '19:00' });
  await a.markBatchPaid(first.id, '2026-12', { paidOn: '2026-12-04', amountReceived: 3000 });
  const original = JSON.parse(await a.exportBackupJson());
  const b = make();
  await b.refresh();
  const result = await b.importBackupJson(JSON.stringify(original), { replace: true });
  const imported = JSON.parse(await b.exportBackupJson());
  expect(result).toEqual({ institutions: 2, guardias: 3, cobros: 1 });
  for (const key of ['institutions', 'guardias', 'cobros', 'prefs'])
    expect(imported[key]).toEqual(original[key]);
  const s = b.getSnapshot();
  expect(s.guardias.reduce((sum, g) => sum + g.amount, 0)).toBe(4500);
  expect(
    s.batches.map((x) => ({ total: x.total, status: x.status })).sort((x, y) => x.total - y.total),
  ).toEqual([
    { total: 1200, status: 'pendiente' },
    { total: 3300, status: 'cobrado' },
  ]);
  expect(s.deletedGuardias).toHaveLength(1);
  expect(await b.db.outbox.count()).toBe(7);
  console.log(
    JSON.stringify({
      exported: {
        institutions: original.institutions.length,
        guardias: original.guardias.length,
        cobros: original.cobros.length,
      },
      imported: result,
      total: 4500,
      deleted: 1,
      queued: await b.db.outbox.count(),
    }),
  );
});
it('examines replace when backup omits an institution referenced by its shift', async () => {
  const source = make();
  await source.refresh();
  const rates = {
    diurna: { semana: 100, finde: 100, feriado: 100 },
    nocturna: { semana: 200, finde: 200, feriado: 200 },
  };
  const inst = await source.saveInstitution({
    name: 'Ficticia',
    color: '#123456',
    rates,
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await source.saveGuardia(inst.id, { date: '2026-12-01', start: '07:00', end: '19:00' });
  const original = JSON.parse(await source.exportBackupJson());
  const target = make();
  await target.refresh();
  await target.importBackupJson(JSON.stringify(original));
  const malformed = { ...original, institutions: [] };
  const before = await target.exportBackupJson();
  const beforeOutbox = await target.db.outbox.count();
  await expect(
    target.importBackupJson(JSON.stringify(malformed), { replace: true }),
  ).rejects.toBeInstanceOf(ValidationException);
  expect(await target.exportBackupJson()).toBe(before);
  expect(await target.db.outbox.count()).toBe(beforeOutbox);
  await target.importBackupJson(JSON.stringify(malformed), { replace: false });
  expect(target.getSnapshot().institutions).toHaveLength(1);
  expect(target.getSnapshot().guardias).toHaveLength(1);
});
