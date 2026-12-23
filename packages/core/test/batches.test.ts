import { describe, expect, it } from 'vitest';
import {
  buildBatches,
  canMoveGuardia,
  createGuardia,
  createRecord,
  dueDate,
  isGuardiaLocked,
  softDelete,
  totalDebt,
  overdueDebt,
  type Cobro,
  type Guardia,
} from '../src';
import { IPS, PY, fixedClock, seqIds } from './fixtures';

const OTHER = { ...IPS, id: '22222222-2222-4222-8222-222222222222', diaPago: 10 };

function g(date: string, start = '07:00', end = '19:00', inst = IPS): Guardia {
  return createGuardia(inst, { date, start, end }, PY, fixedClock(), seqIds());
}

function cobro(institutionId: string, period: string, amountReceived: number | null = null): Cobro {
  return createRecord(
    { institutionId, period, paidOn: '2026-12-04', amountReceived, note: '' },
    fixedClock(),
    seqIds(),
  );
}

describe('R9 due date', () => {
  it('November + day 5 → 5 December', () => expect(dueDate('2026-11', 5)).toBe('2026-12-05'));
  it('December rolls into next year', () => expect(dueDate('2026-12', 28)).toBe('2027-01-28'));
});

describe('R8/R10 monthly batches', () => {
  const guardias = [
    g('2026-11-03'),
    g('2026-11-08', '19:00', '07:00'),
    g('2026-12-01'),
    g('2026-11-20', '07:00', '19:00', OTHER),
  ];
  const insts = [IPS, OTHER];

  it('groups by institution + month and sums the amounts', () => {
    const b = buildBatches({ guardias, cobros: [], institutions: insts, today: '2026-12-02' });
    expect(b.map((x) => x.key)).toEqual([
      `${IPS.id}|2026-12`,
      `${IPS.id}|2026-11`,
      `${OTHER.id}|2026-11`,
    ]);
    const nov = b.find((x) => x.key === `${IPS.id}|2026-11`)!;
    expect(nov).toMatchObject({
      count: 2,
      hours: 24,
      total: 600_000 + 816_000,
      status: 'pendiente',
      dueDate: '2026-12-05',
      daysUntilDue: 3,
    });
  });

  it('a forgotten guardia lands in the right batch by itself', () => {
    const late = [...guardias, g('2026-11-25')];
    const nov = buildBatches({
      guardias: late,
      cobros: [],
      institutions: insts,
      today: '2026-12-02',
    }).find((x) => x.key === `${IPS.id}|2026-11`)!;
    expect(nov.count).toBe(3);
  });

  it('status: due today is pendiente, the day after is atrasado', () => {
    const today = buildBatches({ guardias, cobros: [], institutions: insts, today: '2026-12-05' });
    expect(today.find((x) => x.key === `${IPS.id}|2026-11`)).toMatchObject({
      status: 'pendiente',
      daysUntilDue: 0,
    });
    const after = buildBatches({ guardias, cobros: [], institutions: insts, today: '2026-12-07' });
    expect(after.find((x) => x.key === `${IPS.id}|2026-11`)).toMatchObject({
      status: 'atrasado',
      daysOverdue: 2,
    });
  });

  it('cobrado when a cobro exists; received defaults to the total', () => {
    const b = buildBatches({
      guardias,
      cobros: [cobro(IPS.id, '2026-11')],
      institutions: insts,
      today: '2026-12-20',
    });
    const nov = b.find((x) => x.key === `${IPS.id}|2026-11`)!;
    expect(nov).toMatchObject({ status: 'cobrado', received: 1_416_000, daysOverdue: 0 });
  });

  it('a deleted cobro unlocks again (desmarcar)', () => {
    const c = softDelete(cobro(IPS.id, '2026-11'));
    const b = buildBatches({ guardias, cobros: [c], institutions: insts, today: '2026-12-02' });
    expect(b.find((x) => x.key === `${IPS.id}|2026-11`)!.status).toBe('pendiente');
  });

  it('deleted guardias are left out', () => {
    const b = buildBatches({
      guardias: [softDelete(guardias[0]!), guardias[1]!],
      cobros: [],
      institutions: insts,
      today: '2026-12-02',
    });
    expect(b[0]!.total).toBe(816_000);
  });

  it('te deben = every batch not received; overdue part separately', () => {
    const b = buildBatches({
      guardias,
      cobros: [cobro(OTHER.id, '2026-11')],
      institutions: insts,
      today: '2026-12-07',
    });
    expect(totalDebt(b)).toBe(1_416_000 + 600_000);
    expect(overdueDebt(b)).toBe(1_416_000);
  });
});

describe('R12 lock', () => {
  const cobros = [cobro(IPS.id, '2026-11')];
  it('guardias of a paid batch are locked', () => {
    expect(isGuardiaLocked(g('2026-11-03'), cobros)).toBe(true);
    expect(isGuardiaLocked(g('2026-12-03'), cobros)).toBe(false);
    expect(isGuardiaLocked(g('2026-11-03', '07:00', '19:00', OTHER), cobros)).toBe(false);
  });
  it('cannot move into or out of a locked batch', () => {
    expect(canMoveGuardia(g('2026-12-03'), { date: '2026-11-30' }, cobros)).toBe(false);
    expect(canMoveGuardia(g('2026-11-03'), { date: '2026-12-01' }, cobros)).toBe(false);
    expect(canMoveGuardia(g('2026-12-03'), { date: '2026-12-04' }, cobros)).toBe(true);
  });
});

describe('V2-3 partial payments', () => {
  const guardias = [g('2026-11-03'), g('2026-11-08', '19:00', '07:00')];
  const pago = (amount: number, paidOn: string, deleted = false) => {
    const p = createRecord(
      { institutionId: IPS.id, period: '2026-11', paidOn, amount, note: '' },
      fixedClock(),
      seqIds(),
    );
    return deleted ? softDelete(p, fixedClock()) : p;
  };

  it('lists live payments oldest first and sums them, keeping the batch open', () => {
    const [nov] = buildBatches({
      guardias,
      cobros: [],
      pagos: [
        pago(500_000, '2026-12-16'),
        pago(400_000, '2026-12-02'),
        pago(9, '2026-12-03', true),
      ],
      institutions: [IPS],
      today: '2026-12-20',
    });
    expect(nov!.pagos.map((p) => p.paidOn)).toEqual(['2026-12-02', '2026-12-16']);
    expect(nov!.paidSoFar).toBe(900_000);
    expect(nov!.status).toBe('atrasado');
    expect(isGuardiaLocked(guardias[0]!, [])).toBe(false);
  });

  it('counts only what is left in the debt', () => {
    const batches = buildBatches({
      guardias,
      cobros: [],
      pagos: [pago(500_000, '2026-12-02')],
      institutions: [IPS],
      today: '2026-12-20',
    });
    expect(totalDebt(batches)).toBe(batches[0]!.total - 500_000);
    expect(overdueDebt(batches)).toBe(batches[0]!.total - 500_000);
  });

  it('keeps older callers without pagos working', () => {
    const [nov] = buildBatches({ guardias, cobros: [], institutions: [IPS], today: '2026-12-02' });
    expect(nov!.pagos).toEqual([]);
    expect(nov!.paidSoFar).toBe(0);
  });
});
