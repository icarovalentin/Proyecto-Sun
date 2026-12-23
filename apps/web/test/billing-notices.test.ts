import { describe, expect, it } from 'vitest';
import type { Batch } from '@sun/core';
import { billingNotices } from '../src/finanzas/finanzasModel';

function batch(
  key: string,
  fields: Pick<Batch, 'institutionId' | 'period' | 'dueDate' | 'total'> &
    Partial<Pick<Batch, 'status' | 'cobro'>>,
): Batch {
  return {
    key,
    institutionId: fields.institutionId,
    period: fields.period,
    guardias: [],
    count: 0,
    hours: 0,
    total: fields.total,
    cobro: fields.cobro ?? null,
    received: fields.cobro ? fields.total : null,
    pagos: [],
    paidSoFar: 0,
    dueDate: fields.dueDate,
    status: fields.status ?? 'pendiente',
    daysOverdue: 0,
    daysUntilDue: 0,
  };
}

describe('billingNotices (V11-6)', () => {
  it('classifies unpaid overdue and near-due batches using calendar dates', () => {
    const notices = billingNotices(
      [
        batch('late', {
          institutionId: 'ips',
          period: '2026-10',
          dueDate: '2026-12-01',
          total: 100,
          status: 'pendiente',
        }),
        batch('today', {
          institutionId: 'migone',
          period: '2026-11',
          dueDate: '2026-12-10',
          total: 200,
        }),
        batch('week', {
          institutionId: 'clinicas',
          period: '2026-11',
          dueDate: '2026-12-17',
          total: 300,
        }),
        batch('outside-window', {
          institutionId: 'other',
          period: '2026-12',
          dueDate: '2026-12-18',
          total: 400,
        }),
        batch('paid', {
          institutionId: 'paid',
          period: '2026-10',
          dueDate: '2026-12-01',
          total: 500,
          status: 'cobrado',
          cobro: {
            id: 'cobro-1',
            institutionId: 'paid',
            period: '2026-10',
            paidOn: '2026-11-30',
            amountReceived: 500,
            note: '',
            createdAt: '2026-11-30T00:00:00.000Z',
            updatedAt: '2026-11-30T00:00:00.000Z',
            deletedAt: null,
          },
        }),
      ],
      '2026-12-10',
    );

    expect(notices).toEqual([
      {
        batchKey: 'late',
        institutionId: 'ips',
        period: '2026-10',
        dueDate: '2026-12-01',
        total: 100,
        kind: 'overdue',
        days: 9,
      },
      {
        batchKey: 'today',
        institutionId: 'migone',
        period: '2026-11',
        dueDate: '2026-12-10',
        total: 200,
        kind: 'dueSoon',
        days: 0,
      },
      {
        batchKey: 'week',
        institutionId: 'clinicas',
        period: '2026-11',
        dueDate: '2026-12-17',
        total: 300,
        kind: 'dueSoon',
        days: 7,
      },
    ]);
  });

  it('orders equal dates deterministically by institution and batch key', () => {
    const notices = billingNotices(
      [
        batch('z-key', {
          institutionId: 'zeta',
          period: '2026-11',
          dueDate: '2026-12-12',
          total: 100,
        }),
        batch('a-key', {
          institutionId: 'alpha',
          period: '2026-11',
          dueDate: '2026-12-12',
          total: 200,
        }),
      ],
      '2026-12-10',
    );

    expect(notices.map((notice) => notice.batchKey)).toEqual(['a-key', 'z-key']);
  });

  it('uses date-only arithmetic across a day boundary without local timezone conversion', () => {
    const notices = billingNotices(
      [
        batch('tomorrow', {
          institutionId: 'ips',
          period: '2026-02',
          dueDate: '2026-03-02',
          total: 100,
        }),
      ],
      '2026-03-01',
    );

    expect(notices[0]?.days).toBe(1);
  });
});
