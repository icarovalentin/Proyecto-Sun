import { describe, expect, it } from 'vitest';
import { computeRevenueGoal } from '../src/resumen/resumenModel';
import { normalizeMonthlyGoal } from '../src/data/store';

const guardia = (id: string, date: string, amount: number, deletedAt: string | null = null) => ({
  id,
  institutionId: 'ips',
  date,
  start: '07:00',
  end: '19:00',
  jornada: 'diurna' as const,
  tipoDia: 'semana' as const,
  holidayName: null,
  hours: 12,
  rate: 75_000,
  suggestedAmount: amount,
  amount,
  amountIsManual: false,
  note: '',
  createdAt: `${date}T12:00:00Z`,
  updatedAt: `${date}T12:00:00Z`,
  deletedAt,
});

describe('computeRevenueGoal', () => {
  it('uses the selected month generated total and clamps only the bar', () => {
    const result = computeRevenueGoal({
      goal: 1_000_000,
      scope: { kind: 'month', period: '2026-11' },
      today: '2026-12-17',
      guardias: [
        guardia('nov', '2026-11-10', 1_200_000),
        guardia('dec', '2026-12-10', 900_000),
        guardia('deleted', '2026-11-12', 500_000, '2026-11-13T00:00:00Z'),
      ],
    });

    expect(result).toMatchObject({
      period: '2026-11',
      generated: 1_200_000,
      goal: 1_000_000,
      percent: 120,
      barPercent: 100,
      status: 'reached',
    });
  });

  it('uses the current month for year and all scopes', () => {
    const guardias = [
      guardia('nov', '2026-11-10', 1_200_000),
      guardia('dec', '2026-12-10', 900_000),
    ];
    expect(
      computeRevenueGoal({
        goal: 1_000_000,
        scope: { kind: 'year', year: '2026' },
        today: '2026-12-17',
        guardias,
      }),
    ).toMatchObject({ period: '2026-12', generated: 900_000, percent: 90, status: 'progress' });
    expect(
      computeRevenueGoal({
        goal: 1_000_000,
        scope: { kind: 'all' },
        today: '2026-12-17',
        guardias,
      }).period,
    ).toBe('2026-12');
  });

  it('treats missing, zero and invalid goals as unconfigured', () => {
    for (const goal of [null, 0, -1, Number.NaN, 1.5]) {
      expect(
        computeRevenueGoal({
          goal,
          scope: { kind: 'month', period: '2026-12' },
          today: '2026-12-17',
          guardias: [guardia('dec', '2026-12-10', 900_000)],
        }).status,
      ).toBe('empty');
    }
  });
});

describe('normalizeMonthlyGoal', () => {
  it('keeps only positive safe integer amounts at the persistence boundary', () => {
    expect(normalizeMonthlyGoal(1_000_000)).toBe(1_000_000);
    expect(normalizeMonthlyGoal(0)).toBeNull();
    expect(normalizeMonthlyGoal(-1)).toBeNull();
    expect(normalizeMonthlyGoal(1.5)).toBeNull();
    expect(normalizeMonthlyGoal('1000000')).toBeNull();
  });
});
