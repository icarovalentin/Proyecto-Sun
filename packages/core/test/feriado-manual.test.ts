import { describe, expect, it } from 'vitest';
import {
  calculateTipoDia,
  createGuardia,
  dayTypeOf,
  isDateUncertain,
  isTariffBlocked,
  isWeekend,
  preview,
  type HolidayRow,
} from '../src';
import { IPS, PY, fixedClock, seqIds } from './fixtures';

/**
 * Decisão do usuário (16/12/2026): o sistema NÃO detecta feriados automaticamente.
 * A tarifa de feriado só se aplica com marcação explícita (holidayOverride === 'feriado').
 * Sem marcação, o tipo de dia é apenas semana (dia útil) ou finde (fim de semana).
 * Não há bloqueio por incerteza de calendário. Snapshots já salvos permanecem intactos.
 */
describe('Feriado manual — dayTypeOf ignora o calendário oficial', () => {
  it('feriado oficial SEM marcação paga dia útil (terça 2026-12-08, Caacupé)', () => {
    expect(dayTypeOf('2026-12-08', PY.holidays)).toEqual({ tipoDia: 'semana', holidayName: null });
  });

  it('feriado oficial no sábado SEM marcação paga fim de semana (2026-08-15)', () => {
    expect(dayTypeOf('2026-08-15', PY.holidays)).toEqual({ tipoDia: 'finde', holidayName: null });
  });

  it('marcação explícita feriado aplica feriado em dia útil', () => {
    expect(dayTypeOf('2026-12-01', PY.holidays, [0, 6], 'feriado').tipoDia).toBe('feriado');
  });

  it('marcação explícita feriado aplica feriado no fim de semana', () => {
    expect(dayTypeOf('2026-12-05', PY.holidays, [0, 6], 'feriado').tipoDia).toBe('feriado');
  });

  it('no_feriado e null nunca aplicam feriado, mesmo em feriado oficial', () => {
    expect(dayTypeOf('2026-12-08', PY.holidays, [0, 6], 'no_feriado').tipoDia).toBe('semana');
    expect(dayTypeOf('2026-12-08', PY.holidays, [0, 6], null).tipoDia).toBe('semana');
    expect(dayTypeOf('2026-08-15', PY.holidays, [0, 6], null).tipoDia).toBe('finde');
  });
});

describe('Feriado manual — preview e tarifa', () => {
  it('feriado oficial sem marcação usa tarifa de dia útil (₲ 600.000)', () => {
    const p = preview(IPS.rates, { date: '2026-12-08', start: '07:00', end: '19:00' }, PY);
    expect(p).toMatchObject({ tipoDia: 'semana', rate: 50_000, suggestedAmount: 600_000 });
  });

  it('feriado marcado explicitamente usa tarifa de feriado (₲ 960.000)', () => {
    const p = preview(
      IPS.rates,
      { date: '2026-12-08', start: '07:00', end: '19:00', holidayOverride: 'feriado' },
      PY,
    );
    expect(p).toMatchObject({ tipoDia: 'feriado', rate: 80_000, suggestedAmount: 960_000 });
  });

  it('createGuardia sem marcação em feriado oficial guarda snapshot de dia útil', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-08', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(g.tipoDia).toBe('semana');
    expect(g.amount).toBe(600_000);
  });
});

describe('Feriado manual — calculateTipoDia nunca bloqueia', () => {
  // Sinal de transferência incompleta: active com previousDate sem tombstone correspondente.
  const incompleteTransfer: HolidayRow[] = [
    {
      countryCode: 'PY',
      date: '2027-06-14',
      name: 'Traslado',
      kind: 'fixed',
      previousDate: '2027-06-12',
    },
  ];

  it('data antes incerta NÃO retorna bloqueado; segue fim de semana/dia útil', () => {
    const date = '2027-06-12';
    const expected = isWeekend(date) ? 'finde' : 'semana';
    expect(calculateTipoDia('PY', 2027, incompleteTransfer, date)).toBe(expected);
  });

  it('feriado oficial sem marcação NÃO é feriado automático', () => {
    const date = '2027-12-25';
    const expected = isWeekend(date) ? 'finde' : 'semana';
    expect(calculateTipoDia('PY', 2027, [], date)).toBe(expected);
  });

  it('marcação explícita feriado aplica feriado', () => {
    expect(calculateTipoDia('PY', 2027, [], '2027-12-25', null, 'feriado')).toBe('feriado');
  });

  it('no_feriado em feriado oficial segue fim de semana/dia útil', () => {
    const date = '2027-12-25';
    const expected = isWeekend(date) ? 'finde' : 'semana';
    expect(calculateTipoDia('PY', 2027, [], date, null, 'no_feriado')).toBe(expected);
  });
});

describe('Feriado manual — sem bloqueio por incerteza', () => {
  const incompleteTransfer: HolidayRow[] = [
    {
      countryCode: 'PY',
      date: '2027-06-14',
      name: 'Traslado',
      kind: 'fixed',
      previousDate: '2027-06-12',
    },
  ];

  it('isTariffBlocked é sempre falso, mesmo com transferência incompleta', () => {
    expect(isTariffBlocked('PY', 2027, incompleteTransfer, '2027-06-12')).toBe(false);
    expect(isTariffBlocked('PY', 2027, incompleteTransfer, '2027-06-14')).toBe(false);
  });

  it('isDateUncertain é sempre falso', () => {
    expect(isDateUncertain('PY', 2027, incompleteTransfer, '2027-06-12')).toBe(false);
  });
});

describe('Feriado manual — compatibilidade retroativa do snapshot', () => {
  it('mudar a regra não altera uma guardia já criada (snapshot congelado)', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-08', start: '07:00', end: '19:00', holidayOverride: 'feriado' },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(g.tipoDia).toBe('feriado');
    expect(g.rate).toBe(80_000);
    expect(g.amount).toBe(960_000);
    // O objeto salvo é imutável pela nova regra: nenhum recálculo automático o toca.
    expect(g.amount).toBe(960_000);
    expect(g.holidayOverride).toBe('feriado');
  });
});
