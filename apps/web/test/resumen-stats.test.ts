import { describe, expect, it } from 'vitest';
import type { Guardia, Institution } from '@sun/core';
import { computeResumen } from '../src/resumen/resumenModel';

const baseMeta = {
  id: 'fixture',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
};

function guardia(
  id: string,
  fields: Pick<Guardia, 'institutionId' | 'date' | 'jornada' | 'tipoDia' | 'amount'> &
    Partial<Pick<Guardia, 'hours' | 'deletedAt'>>,
): Guardia {
  return {
    ...baseMeta,
    id,
    institutionId: fields.institutionId,
    date: fields.date,
    start: fields.jornada === 'nocturna' ? '19:00' : '07:00',
    end: fields.jornada === 'nocturna' ? '07:00' : '19:00',
    jornada: fields.jornada,
    tipoDia: fields.tipoDia,
    holidayName: fields.tipoDia === 'feriado' ? 'Feriado fictício' : null,
    hours: fields.hours ?? 12,
    rate: fields.amount,
    suggestedAmount: fields.amount,
    amount: fields.amount,
    amountIsManual: false,
    note: '',
    deletedAt: fields.deletedAt ?? null,
  };
}

function institution(id: string, name: string): Institution {
  return {
    ...baseMeta,
    id,
    name,
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 100, finde: 100, feriado: 100 },
      nocturna: { semana: 100, finde: 100, feriado: 100 },
    },
    times: {
      diurna: { start: '07:00', end: '19:00' },
      nocturna: { start: '19:00', end: '07:00' },
    },
    diaPago: 10,
  };
}

function summary(
  guardias: readonly Guardia[],
  institutions: readonly Institution[] = [],
  scope: Parameters<typeof computeResumen>[0]['scope'] = { kind: 'month', period: '2026-12' },
) {
  return computeResumen({
    scope,
    guardias,
    batches: [],
    institutions,
    today: '2026-12-15',
    locale: 'en-US',
  });
}

describe('V11-4 Resumen statistics', () => {
  it('counts nocturnal guardias, including the nocturnal half of a 24h pair, and holidays', () => {
    const result = summary([
      guardia('day', {
        institutionId: 'a',
        date: '2026-12-02',
        jornada: 'diurna',
        tipoDia: 'semana',
        amount: 100,
      }),
      guardia('night', {
        institutionId: 'a',
        date: '2026-12-03',
        jornada: 'nocturna',
        tipoDia: 'semana',
        amount: 120,
      }),
      guardia('24h-day', {
        institutionId: 'a',
        date: '2026-12-08',
        jornada: 'diurna',
        tipoDia: 'feriado',
        amount: 150,
      }),
      guardia('24h-night', {
        institutionId: 'a',
        date: '2026-12-08',
        jornada: 'nocturna',
        tipoDia: 'feriado',
        amount: 150,
      }),
    ]);

    expect(result.statistics.nocturnaCount).toBe(2);
    expect(result.statistics.nocturnaPct).toBe(50);
    expect(result.statistics.holidayGuardias).toBe(2);
  });

  it('chooses the top institution by count, then amount, then name', () => {
    const result = summary(
      [
        guardia('alpha-1', {
          institutionId: 'alpha',
          date: '2026-12-01',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 150,
        }),
        guardia('alpha-2', {
          institutionId: 'alpha',
          date: '2026-12-02',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 150,
        }),
        guardia('beta-1', {
          institutionId: 'beta',
          date: '2026-12-03',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 200,
        }),
        guardia('beta-2', {
          institutionId: 'beta',
          date: '2026-12-04',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 100,
        }),
        guardia('gamma-1', {
          institutionId: 'gamma',
          date: '2026-12-05',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 10,
        }),
        guardia('gamma-2', {
          institutionId: 'gamma',
          date: '2026-12-06',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 10,
        }),
        guardia('gamma-3', {
          institutionId: 'gamma',
          date: '2026-12-07',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 10,
        }),
      ],
      [institution('alpha', 'Alpha'), institution('beta', 'Beta'), institution('gamma', 'Gamma')],
    );

    expect(result.statistics.topInstitution).toMatchObject({
      institutionId: 'gamma',
      name: 'Gamma',
      count: 3,
      amount: 30,
    });

    const amountTie = summary(
      [
        guardia('alpha-1', {
          institutionId: 'alpha',
          date: '2026-12-01',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 150,
        }),
        guardia('alpha-2', {
          institutionId: 'alpha',
          date: '2026-12-02',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 150,
        }),
        guardia('beta-1', {
          institutionId: 'beta',
          date: '2026-12-03',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 200,
        }),
        guardia('beta-2', {
          institutionId: 'beta',
          date: '2026-12-04',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 200,
        }),
      ],
      [institution('alpha', 'Alpha'), institution('beta', 'Beta')],
    );
    expect(amountTie.statistics.topInstitution?.name).toBe('Beta');
  });

  it('uses alphabetical name as the final tie-breaker and returns empty statistics for an empty scope', () => {
    const tied = summary(
      [
        guardia('z', {
          institutionId: 'z',
          date: '2026-12-01',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 300,
        }),
        guardia('a', {
          institutionId: 'a',
          date: '2026-12-02',
          jornada: 'diurna',
          tipoDia: 'semana',
          amount: 300,
        }),
      ],
      [institution('z', 'Zulu'), institution('a', 'Alpha')],
    );
    expect(tied.statistics.topInstitution?.name).toBe('Alpha');

    const empty = summary([
      guardia('outside', {
        institutionId: 'a',
        date: '2026-11-30',
        jornada: 'nocturna',
        tipoDia: 'feriado',
        amount: 999,
      }),
    ]);
    expect(empty.statistics).toEqual({
      nocturnaCount: 0,
      nocturnaPct: 0,
      topInstitution: null,
      holidayGuardias: 0,
    });
  });
});
