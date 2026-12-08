import { describe, it, expect } from 'vitest';
import type { Guardia } from '../src/schema';
import {
  buildBatches,
  totalsByTipo,
  countByTipo,
  filterGuardiasByTipo,
  zeroTotalsByTipo,
} from '../src/batches';
import { createGuardia } from '../src/guardias';
import { IPS, PY, fixedClock, seqIds } from './fixtures';

function makeGuardia(
  tipo: 'regular' | 'esporadica' | 'cobertura',
  amount: number,
  deletedAt?: string,
): Pick<Guardia, 'tipo' | 'amount' | 'deletedAt'> {
  return { tipo, amount, deletedAt: deletedAt ?? null };
}

describe('batches: totais e contagem por tipo de guardia', () => {
  it('zeroTotalsByTipo retorna zeros', () => {
    const z = zeroTotalsByTipo();
    expect(z.regular).toBe(0);
    expect(z.esporadica).toBe(0);
    expect(z.cobertura).toBe(0);
  });

  it('totalsByTipo soma corretamente', () => {
    const guardias = [
      makeGuardia('regular', 100000),
      makeGuardia('regular', 200000),
      makeGuardia('esporadica', 150000),
      makeGuardia('cobertura', 300000),
      makeGuardia('regular', 50000),
    ];
    const out = totalsByTipo(guardias);
    expect(out.regular).toBe(350000);
    expect(out.esporadica).toBe(150000);
    expect(out.cobertura).toBe(300000);
  });

  it('totalsByTipo ignora guardias excluídas (soft delete)', () => {
    const guardias = [
      makeGuardia('regular', 100000),
      makeGuardia('esporadica', 150000, '2026-01-01T00:00:00Z'),
      makeGuardia('cobertura', 300000),
    ];
    const out = totalsByTipo(guardias);
    expect(out.regular).toBe(100000);
    expect(out.esporadica).toBe(0);
    expect(out.cobertura).toBe(300000);
  });

  it('countByTipo conta corretamente', () => {
    const guardias = [
      makeGuardia('regular', 100000),
      makeGuardia('regular', 200000),
      makeGuardia('esporadica', 150000),
      makeGuardia('cobertura', 300000),
      makeGuardia('cobertura', 50000),
    ];
    const out = countByTipo(guardias);
    expect(out.regular).toBe(2);
    expect(out.esporadica).toBe(1);
    expect(out.cobertura).toBe(2);
  });

  it('countByTipo ignora excluídas', () => {
    const guardias = [
      makeGuardia('regular', 100000),
      makeGuardia('esporadica', 150000, '2026-01-01T00:00:00Z'),
    ];
    const out = countByTipo(guardias);
    expect(out.regular).toBe(1);
    expect(out.esporadica).toBe(0);
  });

  it('filterGuardiasByTipo: showCoberturas=false mantém apenas regular', () => {
    const guardias = [
      makeGuardia('regular', 100000),
      makeGuardia('esporadica', 150000),
      makeGuardia('cobertura', 300000),
    ];
    const out = filterGuardiasByTipo(guardias, false);
    expect(out).toHaveLength(1);
    expect(out[0]?.tipo).toBe('regular');
  });

  it('filterGuardiasByTipo: showCoberturas=true mantém todas (exceto excluídas)', () => {
    const guardias = [
      makeGuardia('regular', 100000),
      makeGuardia('esporadica', 150000),
      makeGuardia('cobertura', 300000),
      makeGuardia('regular', 50000, '2026-01-01T00:00:00Z'),
    ];
    const out = filterGuardiasByTipo(guardias, true);
    expect(out).toHaveLength(3);
    const tipos = out.map((g) => g.tipo).sort();
    expect(tipos).toEqual(['cobertura', 'esporadica', 'regular']);
  });
});

describe('buildBatches: coberturas entram no lote da instituição registrada', () => {
  const OTHER = { ...IPS, id: '22222222-2222-4222-8222-222222222222' };

  it('cobertura com institucionOriginalId diferente soma no lote da instituição alvo', () => {
    const regular = createGuardia(
      IPS,
      { date: '2026-11-03', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    const cobertura = createGuardia(
      IPS,
      {
        date: '2026-11-10',
        start: '07:00',
        end: '19:00',
        tipo: 'cobertura',
        coberturaDe: 'Dr. Javier',
        institucionOriginalId: OTHER.id,
      },
      PY,
      fixedClock(),
      seqIds(),
    );
    const batches = buildBatches({
      guardias: [regular, cobertura],
      cobros: [],
      institutions: [IPS, OTHER],
      today: '2026-12-02',
    });
    expect(batches.map((b) => b.key)).toEqual([`${IPS.id}|2026-11`]);
    expect(batches[0]?.total).toBe(regular.amount + cobertura.amount);
    expect(batches[0]?.guardias).toHaveLength(2);
  });

  it('esporádica e cobertura não criam lote separado da instituição original', () => {
    const esporadica = createGuardia(
      IPS,
      { date: '2026-11-12', start: '07:00', end: '19:00', tipo: 'esporadica' },
      PY,
      fixedClock(),
      seqIds(),
    );
    const batches = buildBatches({
      guardias: [esporadica],
      cobros: [],
      institutions: [IPS, OTHER],
      today: '2026-12-02',
    });
    expect(batches.map((b) => b.key)).toEqual([`${IPS.id}|2026-11`]);
  });
});
