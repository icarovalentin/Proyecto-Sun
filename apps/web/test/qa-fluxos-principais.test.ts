import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { LockedError, SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { MemoryRemote } from '../../../packages/data/test/memory-remote';

/**
 * F4-1 (fatia offline): os fluxos principais do app de ponta a ponta no SunStore,
 * com dois aparelhos da mesma conta e um servidor em memória que imita o Supabase.
 * Registrar sem sinal, sincronizar, mover, cobrar, editar bloqueado, desmarcar,
 * cobrar de novo, exportar e ver tudo igual no segundo aparelho.
 */

const dbs: SunDatabase[] = [];

/** One clock for both devices, always moving forward, so last-write-wins has a real order. */
function sharedClock() {
  let tick = Date.parse('2026-12-04T12:00:00.000Z');
  return { now: () => new Date((tick += 1_000)).toISOString() };
}

function device(name: string, clock: { now: () => string }) {
  const db = new SunDatabase(`sun-qa-fluxos-${name}-${crypto.randomUUID()}`);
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

function byId<T extends { id: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.id.localeCompare(b.id));
}

describe('F4-1: fluxos principais offline entre dois aparelhos', () => {
  it('registra, move, cobra, bloqueia, desmarca, exporta e sincroniza', async () => {
    const clock = sharedClock();
    const remote = new MemoryRemote();
    const a = device('a', clock);
    const b = device('b', clock);
    await a.init();
    await b.init();

    // Registrar sem sinal: tudo fica no aparelho e na fila.
    remote.online = false;
    const inst = await a.saveInstitution({
      name: 'Sanatorio Ficticio',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    // Martes y miércoles de noviembre de 2026, días de semana sin feriado.
    const diurna = await a.saveGuardia(inst.id, {
      date: '2026-11-03',
      start: '07:00',
      end: '19:00',
    });
    const nocturna = await a.saveGuardia(inst.id, {
      date: '2026-11-04',
      start: '19:00',
      end: '07:00',
    });
    expect(diurna.amount).toBe(900_000);
    expect(nocturna.amount).toBe(1_080_000);
    expect((await a.refresh()).pendingChanges).toBeGreaterThan(0);
    await expect(a.syncWithRemote(remote)).rejects.toThrow('offline');
    expect((await a.refresh()).guardias).toHaveLength(2);

    // Volta o sinal: a fila sobe inteira.
    remote.online = true;
    await a.syncWithRemote(remote);
    expect((await a.refresh()).pendingChanges).toBe(0);
    expect(remote.all('guardias')).toHaveLength(2);

    // Mover a noturna para quinta: mesma tarifa de dia de semana.
    const { after: movida } = await a.moveGuardia(nocturna.id, '2026-11-05');
    expect(movida.date).toBe('2026-11-05');
    expect(movida.amount).toBe(1_080_000);

    // Cobrar o lote de novembro.
    const cobro = await a.markBatchPaid(inst.id, '2026-11', {
      paidOn: '2026-12-02',
      amountReceived: 1_980_000,
    });
    const loteCobrado = (await a.refresh()).batches.find(
      (x) => x.institutionId === inst.id && x.period === '2026-11',
    );
    expect(loteCobrado?.status).toBe('cobrado');
    expect(loteCobrado?.total).toBe(1_980_000);

    // Editar ou mover uma guardia de lote cobrado é bloqueado.
    await expect(
      a.saveGuardia(
        inst.id,
        { date: diurna.date, start: diurna.start, end: diurna.end, note: 'bloqueada' },
        diurna.id,
      ),
    ).rejects.toBeInstanceOf(LockedError);
    await expect(a.moveGuardia(diurna.id, '2026-11-10')).rejects.toBeInstanceOf(LockedError);

    // Desmarcar libera a edição.
    await a.unmarkBatchPaid(cobro);
    const editada = await a.saveGuardia(
      inst.id,
      { date: diurna.date, start: diurna.start, end: diurna.end, note: 'editada' },
      diurna.id,
    );
    expect(editada.note).toBe('editada');
    const loteLivre = (await a.refresh()).batches.find((x) => x.institutionId === inst.id);
    expect(loteLivre?.status).not.toBe('cobrado');

    // Cobrar de novo e sincronizar com o segundo aparelho.
    await a.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-03' });
    await a.syncWithRemote(remote);
    await b.syncWithRemote(remote);

    const sa = await a.refresh();
    const sb = await b.refresh();
    expect(sa.pendingChanges).toBe(0);
    expect(sb.pendingChanges).toBe(0);
    expect(sb.conflicts).toHaveLength(0);
    expect(byId(sb.guardias)).toEqual(byId(sa.guardias));
    expect(byId(sb.cobros)).toEqual(byId(sa.cobros));
    expect(sb.cobros).toHaveLength(1);
    const loteNoB = sb.batches.find((x) => x.institutionId === inst.id && x.period === '2026-11');
    expect(loteNoB?.status).toBe('cobrado');
    expect(loteNoB?.total).toBe(1_980_000);
    expect(sb.guardias.find((g) => g.id === nocturna.id)?.date).toBe('2026-11-05');
    expect(sb.guardias.find((g) => g.id === diurna.id)?.note).toBe('editada');

    // O bloqueio do lote vale também no segundo aparelho.
    await expect(
      b.saveGuardia(
        inst.id,
        { date: diurna.date, start: diurna.start, end: diurna.end, note: 'no B' },
        diurna.id,
      ),
    ).rejects.toBeInstanceOf(LockedError);

    // Exportar: os dois aparelhos geram o mesmo conteúdo, incluindo o cobro desmarcado.
    const exportA = JSON.parse(await a.exportBackupJson());
    const exportB = JSON.parse(await b.exportBackupJson());
    for (const key of ['institutions', 'guardias', 'cobros'] as const) {
      expect(byId(exportB[key])).toEqual(byId(exportA[key]));
    }
    const cobrosExportados: { deletedAt: string | null }[] = exportA.cobros;
    expect(cobrosExportados).toHaveLength(2);
    expect(cobrosExportados.filter((c) => c.deletedAt)).toHaveLength(1);
  });
});
