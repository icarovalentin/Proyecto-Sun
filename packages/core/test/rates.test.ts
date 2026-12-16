import { describe, expect, it } from 'vitest';
import {
  create24h,
  createGuardia,
  dayTypeOf,
  jornadaOf,
  preview,
  rateFor,
  rateSource,
  split24,
  DEFAULT_TIMES,
  type Rates,
} from '../src';
import { IPS, PY, fixedClock, seqIds } from './fixtures';

describe('R1 jornada by start time', () => {
  it.each([
    ['07:00', 'diurna'],
    ['12:30', 'diurna'],
    ['18:59', 'diurna'],
    ['19:00', 'nocturna'],
    ['23:00', 'nocturna'],
    ['00:00', 'nocturna'],
    ['06:59', 'nocturna'],
  ] as const)('%s → %s', (start, j) => {
    expect(jornadaOf(start)).toBe(j);
  });
});

describe('R4 day type by start day (feriado manual)', () => {
  it('weekday and weekend without mark; official holiday is not auto-detected', () => {
    expect(dayTypeOf('2026-12-01', PY.holidays).tipoDia).toBe('semana'); // martes
    expect(dayTypeOf('2026-12-05', PY.holidays).tipoDia).toBe('finde'); // sábado
    // 2026-12-08 is Caacupé, but without an explicit mark it pays weekday.
    expect(dayTypeOf('2026-12-08', PY.holidays)).toEqual({ tipoDia: 'semana', holidayName: null });
  });
  it('a Saturday official holiday without mark pays weekend', () => {
    // 15/08/2026 is a Saturday and an official holiday; no mark → finde.
    expect(dayTypeOf('2026-08-15', PY.holidays).tipoDia).toBe('finde');
  });
  it('holiday pricing applies only with an explicit feriado mark', () => {
    // Weekday marked manually as holiday (no official name on this date).
    expect(dayTypeOf('2026-12-01', PY.holidays, [0, 6], 'feriado')).toEqual({
      tipoDia: 'feriado',
      holidayName: null,
    });
    // Official holiday explicitly marked → feriado, with the official name for display.
    expect(dayTypeOf('2026-12-08', PY.holidays, [0, 6], 'feriado')).toEqual({
      tipoDia: 'feriado',
      holidayName: 'Virgen de Caacupé',
    });
    // no_feriado on an official holiday → semana.
    expect(dayTypeOf('2026-12-08', PY.holidays, [0, 6], 'no_feriado')).toEqual({
      tipoDia: 'semana',
      holidayName: null,
    });
    // null (not marked) on an official holiday → semana, never automatic feriado.
    expect(dayTypeOf('2026-12-08', PY.holidays, [0, 6], null)).toEqual({
      tipoDia: 'semana',
      holidayName: null,
    });
    // null on an official holiday Saturday → finde.
    expect(dayTypeOf('2026-08-15', PY.holidays, [0, 6], null)).toEqual({
      tipoDia: 'finde',
      holidayName: null,
    });
  });
});

describe('R5 rate fallback (prototype rule)', () => {
  const sparse: Rates = {
    diurna: { semana: 40_000, finde: null, feriado: 70_000 },
    nocturna: { semana: 45_000, finde: null, feriado: null },
  };
  it('uses the exact rate when filled', () => {
    expect(rateFor(sparse, 'diurna', 'feriado')).toBe(70_000);
  });
  it('empty rate falls back to the same jornada on weekday', () => {
    expect(rateFor(sparse, 'nocturna', 'finde')).toBe(45_000);
    expect(rateFor(sparse, 'nocturna', 'feriado')).toBe(45_000);
    expect(rateSource(sparse, 'nocturna', 'feriado')).toEqual({
      jornada: 'nocturna',
      tipoDia: 'semana',
    });
  });
  it('then to the base', () => {
    const onlyBase: Rates = {
      diurna: { semana: 40_000, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    };
    expect(rateFor(onlyBase, 'nocturna', 'feriado')).toBe(40_000);
    expect(rateFor(onlyBase, 'diurna', 'finde')).toBe(40_000);
    expect(rateSource(onlyBase, 'nocturna', 'feriado')).toEqual({
      jornada: 'diurna',
      tipoDia: 'semana',
    });
  });
  it('a 0 counts as empty', () => {
    const zero: Rates = { ...sparse, nocturna: { semana: 0, finde: 0, feriado: 0 } };
    expect(rateFor(zero, 'nocturna', 'finde')).toBe(40_000);
  });
});

describe('R6 IPS Ingavi examples from the spec', () => {
  it('diurna, martes común, 12 h = ₲ 600.000', () => {
    const p = preview(IPS.rates, { date: '2026-12-01', start: '07:00', end: '19:00' }, PY);
    expect(p).toMatchObject({
      jornada: 'diurna',
      tipoDia: 'semana',
      rate: 50_000,
      hours: 12,
      suggestedAmount: 600_000,
    });
  });
  it('diurna, Caacupé marcado como feriado, 12 h = ₲ 960.000', () => {
    const p = preview(
      IPS.rates,
      { date: '2026-12-08', start: '07:00', end: '19:00', holidayOverride: 'feriado' },
      PY,
    );
    expect(p).toMatchObject({
      tipoDia: 'feriado',
      holidayName: 'Virgen de Caacupé',
      suggestedAmount: 960_000,
    });
  });
  it('diurna, Caacupé SEM marcação, 12 h = ₲ 600.000 (dia útil)', () => {
    const p = preview(IPS.rates, { date: '2026-12-08', start: '07:00', end: '19:00' }, PY);
    expect(p).toMatchObject({ tipoDia: 'semana', holidayName: null, suggestedAmount: 600_000 });
  });
  it('nocturna, Caacupé marcado como feriado, 12 h = ₲ 1.080.000', () => {
    const p = preview(
      IPS.rates,
      { date: '2026-12-08', start: '19:00', end: '07:00', holidayOverride: 'feriado' },
      PY,
    );
    expect(p).toMatchObject({
      jornada: 'nocturna',
      tipoDia: 'feriado',
      hours: 12,
      nextDay: true,
      suggestedAmount: 1_080_000,
    });
  });
  it('24 h en Caacupé marcado como feriado = two guardias = ₲ 2.040.000', () => {
    const [d, n] = create24h(IPS, '2026-12-08', PY, 'diurna', fixedClock(), seqIds(), {
      holidayOverride: 'feriado',
    });
    expect([d.jornada, n.jornada]).toEqual(['diurna', 'nocturna']);
    expect([d.amount, n.amount]).toEqual([960_000, 1_080_000]);
    expect(d.amount + n.amount).toBe(2_040_000);
    expect(d.id).not.toBe(n.id);
  });
});

describe('R2/R3/R4 blocks and midnight', () => {
  it('Friday 19:00 → Saturday 07:00 pays weekday (start day)', () => {
    const p = preview(IPS.rates, { date: '2026-12-04', start: '19:00', end: '07:00' }, PY);
    expect(p).toMatchObject({
      tipoDia: 'semana',
      jornada: 'nocturna',
      suggestedAmount: 720_000,
      nextDay: true,
    });
  });
  it('a night starting the day before a holiday pays by its start day', () => {
    const p = preview(IPS.rates, { date: '2026-12-07', start: '19:00', end: '07:00' }, PY);
    expect(p.tipoDia).toBe('semana');
  });
  it('24 h starting at night: nocturna today + diurna tomorrow', () => {
    expect(split24('2026-12-07', DEFAULT_TIMES, 'nocturna')).toEqual([
      { date: '2026-12-07', start: '19:00', end: '07:00' },
      { date: '2026-12-08', start: '07:00', end: '19:00' },
    ]);
  });
  it('custom institution times keep the hour count', () => {
    const p = preview(IPS.rates, { date: '2026-12-01', start: '06:00', end: '18:00' }, PY);
    expect(p).toMatchObject({ jornada: 'nocturna', hours: 12, suggestedAmount: 720_000 });
  });
  it('fractional hours round to whole guaraníes', () => {
    const rates: Rates = {
      diurna: { semana: 83_333, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    };
    const p = preview(rates, { date: '2026-12-01', start: '07:00', end: '07:20' }, PY);
    expect(p.suggestedAmount).toBe(27_778);
  });
});

describe('snapshot stays when rates change', () => {
  it('changing the institution rate does not touch a registered guardia', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    const raised = {
      ...IPS,
      rates: { ...IPS.rates, diurna: { ...IPS.rates.diurna, semana: 55_000 } },
    };
    expect(raised.rates.diurna.semana).toBe(55_000);
    expect(g.rate).toBe(50_000);
    expect(g.amount).toBe(600_000);
  });
});

describe('bonificación preview and 24h calculation', () => {
  it('treats omitted or null bonificación as 0 and adds positive integers per shift', () => {
    const base = preview(IPS.rates, { date: '2026-12-01', start: '07:00', end: '19:00' }, PY);
    expect(base).toMatchObject({ baseAmount: 600_000, bonificacion: 0, suggestedAmount: 600_000 });

    const withBonus = preview(
      IPS.rates,
      {
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        bonificacion: 75_000,
        holidayOverride: 'feriado',
      },
      PY,
    );
    expect(withBonus).toMatchObject({
      baseAmount: 960_000,
      bonificacion: 75_000,
      suggestedAmount: 1_035_000,
    });
  });

  it('applies bonificación to each guardia of a 24h shift', () => {
    const [d, n] = create24h(IPS, '2026-12-08', PY, 'diurna', fixedClock(), seqIds(), {
      bonificacion: 50_000,
      holidayOverride: 'feriado',
    });
    expect([d.bonificacion, n.bonificacion]).toEqual([50_000, 50_000]);
    expect([d.amount, n.amount]).toEqual([1_010_000, 1_130_000]);
  });
});
