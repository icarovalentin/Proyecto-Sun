import { describe, expect, it } from 'vitest';
import { sortPayments, summarizePayments } from '../src';
import type { Cobro } from '../src';

const payment = (id: string, paidOn: string, amountReceived: number | null): Cobro => ({
  id,
  createdAt: paidOn,
  updatedAt: paidOn,
  deletedAt: null,
  institutionId: 'i',
  period: '2026-12',
  paidOn,
  amountReceived,
  note: '',
});

describe('partial payment contract', () => {
  it('tracks partial, complete and overdue empty batches', () => {
    expect(summarizePayments(1000, [payment('a', '2026-12-10', 400)])).toMatchObject({
      totalReceived: 400,
      remaining: 600,
      status: 'parcial',
      percentage: 40,
    });
    expect(
      summarizePayments(1000, [payment('a', '2026-12-10', 400), payment('b', '2026-12-12', 600)]),
    ).toMatchObject({ totalReceived: 1000, remaining: 0, status: 'cobrado', percentage: 100 });
    expect(summarizePayments(1000, [], true).status).toBe('atrasado');
  });

  it('keeps legacy null amount as a full payment and sorts civil dates deterministically', () => {
    expect(summarizePayments(1000, [payment('legacy', '2026-12-10', null)]).status).toBe('cobrado');
    expect(
      sortPayments([payment('b', '2026-12-11', 1), payment('a', '2026-12-10', 1)]).map((p) => p.id),
    ).toEqual(['a', 'b']);
  });
});
