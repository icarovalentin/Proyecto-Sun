import { describe, expect, it } from 'vitest';
import { DEFAULT_TIMES, type Institution } from '@sun/core';
import { evaluateRegistro } from '../src/guardias/registroModel';

const institution: Institution = {
  id: 'inst-rest',
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
  deletedAt: null,
  name: 'Ficticia',
  color: '#123456',
  rates: {
    diurna: { semana: 100, finde: 100, feriado: 100 },
    nocturna: { semana: 100, finde: 100, feriado: 100 },
  },
  times: DEFAULT_TIMES,
  diaPago: 10,
};

const base = {
  institution,
  date: '2027-01-10' as const,
  blockMode: 'diurna' as const,
  start: '07:00' as const,
  end: '19:00' as const,
  startWith24: 'diurna' as const,
  ctx: { holidays: () => null, weekendDays: [0, 6] as readonly number[] },
  existingGuardias: [
    {
      id: 'existing-1',
      date: '2027-01-09' as const,
      start: '07:00' as const,
      end: '19:00' as const,
      deletedAt: null,
    },
    {
      id: 'existing-2',
      date: '2027-01-09' as const,
      start: '19:00' as const,
      end: '07:00' as const,
      deletedAt: null,
    },
  ] as never[],
};

describe('registro rest alert simulation', () => {
  it('includes selected candidate shifts and exposes the non-blocking warning', () => {
    const evaluation = evaluateRegistro(base);
    expect(evaluation.restAlerts).toHaveLength(1);
    expect(evaluation.restAlerts[0]).toMatchObject({ count: 3, severity: 'warning' });
  });

  it('does not warn in Registro about an unrelated historical streak', () => {
    const evaluation = evaluateRegistro({
      ...base,
      date: '2027-02-10',
      existingGuardias: [
        ...base.existingGuardias,
        { id: 'existing-3', date: '2027-01-10', start: '07:00', end: '19:00' } as never,
      ],
    });
    expect(evaluation.restAlerts).toEqual([]);
  });

  it('expands a candidate 24h pair before checking the streak', () => {
    const evaluation = evaluateRegistro({
      ...base,
      date: '2027-01-10',
      blockMode: '24h',
      startWith24: 'diurna',
    });
    expect(evaluation.shifts).toHaveLength(2);
    expect(evaluation.restAlerts[0]).toMatchObject({ count: 4, severity: 'high' });
  });
});
