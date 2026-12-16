import { describe, expect, it } from 'vitest';
import {
  MANUAL_HOLIDAY_CUTOFF,
  TariffBlockedError,
  calculateTipoDia,
  create24h,
  createGuardia,
  dayTypeOf,
  isDateUncertain,
  isManualHolidayDate,
  isTariffBlocked,
  isWeekend,
  preview,
  snapshotV5,
  type HolidayRow,
  type Rates,
} from '../src';
import { IPS, PY, fixedClock, seqIds } from './fixtures';

/**
 * Decisão do usuário (16/12/2026) com corte inclusivo em 2027-01-01 pela data local do plantão:
 * - Até 2026-12-31: preserva a regra anterior (detecção automática pelo calendário + bloqueio por
 *   incerteza de calendário).
 * - A partir de 2027-01-01: feriado manual — tarifa de feriado só com marcação explícita; sem
 *   detecção automática e sem bloqueio por incerteza.
 * Snapshots já salvos permanecem intactos (sem recálculo automático).
 */

const RATES: Rates = IPS.rates;

function snap2027(date: string, holidayOverride: 'feriado' | 'no_feriado' | null = null) {
  return snapshotV5({
    institution: { id: 'inst-1', rates: RATES },
    shift: { date, start: '07:00', end: '19:00', holidayOverride },
    holidayTable: [],
    validatedCalendar: null,
    country: 'PY',
  });
}

describe('Corte inclusivo em 2027-01-01', () => {
  it('MANUAL_HOLIDAY_CUTOFF é 2027-01-01 e isManualHolidayDate respeita o limite', () => {
    expect(MANUAL_HOLIDAY_CUTOFF).toBe('2027-01-01');
    expect(isManualHolidayDate('2026-12-31')).toBe(false);
    expect(isManualHolidayDate('2027-01-01')).toBe(true);
    expect(isManualHolidayDate('2027-06-12')).toBe(true);
  });

  it('2026-12-25 (Natal) ainda é feriado automático; 2027-01-01 (Ano Novo) sem marcação é dia útil', () => {
    expect(calculateTipoDia('PY', 2026, [], '2026-12-25')).toBe('feriado');
    expect(calculateTipoDia('PY', 2027, [], '2027-01-01')).toBe('semana'); // sexta, manual
    expect(calculateTipoDia('PY', 2027, [], '2027-01-01', null, 'feriado')).toBe('feriado');
  });
});

describe('Até 2026-12-31 — regra anterior preservada (detecção automática)', () => {
  it('dayTypeOf detecta feriado oficial sem marcação', () => {
    expect(dayTypeOf('2026-12-08', PY.holidays)).toEqual({
      tipoDia: 'feriado',
      holidayName: 'Virgen de Caacupé',
    });
    expect(dayTypeOf('2026-08-15', PY.holidays).tipoDia).toBe('feriado'); // sábado feriado
  });

  it('no_feriado suprime o feriado oficial em 2026', () => {
    expect(dayTypeOf('2026-12-08', PY.holidays, [0, 6], 'no_feriado').tipoDia).toBe('semana');
  });

  it('preview em feriado oficial de 2026 sem marcação usa tarifa de feriado (₲ 960.000)', () => {
    const p = preview(IPS.rates, { date: '2026-12-08', start: '07:00', end: '19:00' }, PY);
    expect(p).toMatchObject({ tipoDia: 'feriado', rate: 80_000, suggestedAmount: 960_000 });
  });

  it('calculateTipoDia detecta feriado oficial de 2026 automaticamente', () => {
    expect(calculateTipoDia('PY', 2026, [], '2026-12-08')).toBe('feriado');
  });

  it('transferência incompleta em 2026 ainda bloqueia (regra anterior)', () => {
    const table: HolidayRow[] = [
      {
        countryCode: 'PY',
        date: '2026-06-14',
        name: 'Traslado',
        kind: 'decree',
        previousDate: '2026-06-12',
      },
    ];
    expect(isTariffBlocked('PY', 2026, table, '2026-06-12')).toBe(true);
    expect(isDateUncertain('PY', 2026, table, '2026-06-12')).toBe(true);
    expect(calculateTipoDia('PY', 2026, table, '2026-06-12')).toBe('bloqueado');
    expect(() =>
      snapshotV5({
        institution: { id: 'inst-1', rates: RATES },
        shift: { date: '2026-06-12', start: '07:00', end: '19:00' },
        holidayTable: table,
        validatedCalendar: null,
        country: 'PY',
      }),
    ).toThrow(TariffBlockedError);
  });
});

describe('A partir de 2027-01-01 — feriado manual, sem bloqueio', () => {
  it('dayTypeOf ignora o calendário oficial sem marcação', () => {
    expect(dayTypeOf('2027-12-25', PY.holidays)).toEqual({ tipoDia: 'finde', holidayName: null });
    expect(dayTypeOf('2027-01-01', PY.holidays)).toEqual({ tipoDia: 'semana', holidayName: null });
  });

  it('marcação explícita feriado aplica feriado em dia útil e fim de semana', () => {
    expect(dayTypeOf('2027-01-01', PY.holidays, [0, 6], 'feriado').tipoDia).toBe('feriado');
    expect(dayTypeOf('2027-12-25', PY.holidays, [0, 6], 'feriado').tipoDia).toBe('feriado');
  });

  it('no_feriado e null nunca aplicam feriado automático em 2027+', () => {
    expect(dayTypeOf('2027-12-25', PY.holidays, [0, 6], 'no_feriado').tipoDia).toBe('finde');
    expect(dayTypeOf('2027-12-25', PY.holidays, [0, 6], null).tipoDia).toBe('finde');
  });

  it('preview sem marcação usa tarifa de fim de semana; com marcação usa feriado', () => {
    const unmarked = preview(IPS.rates, { date: '2027-12-25', start: '07:00', end: '19:00' }, PY);
    expect(unmarked).toMatchObject({ tipoDia: 'finde', rate: 58_000, suggestedAmount: 696_000 });
    const marked = preview(
      IPS.rates,
      { date: '2027-12-25', start: '07:00', end: '19:00', holidayOverride: 'feriado' },
      PY,
    );
    expect(marked).toMatchObject({ tipoDia: 'feriado', rate: 80_000, suggestedAmount: 960_000 });
  });

  it('calculateTipoDia nunca retorna bloqueado em 2027+, mesmo com transferência incompleta', () => {
    const table: HolidayRow[] = [
      {
        countryCode: 'PY',
        date: '2027-06-14',
        name: 'Traslado',
        kind: 'decree',
        previousDate: '2027-06-12',
      },
    ];
    const date = '2027-06-12';
    expect(calculateTipoDia('PY', 2027, table, date)).toBe(isWeekend(date) ? 'finde' : 'semana');
    expect(isTariffBlocked('PY', 2027, table, date)).toBe(false);
    expect(isDateUncertain('PY', 2027, table, date)).toBe(false);
  });

  it('snapshotV5 em 2027+ não bloqueia e não cria feriado automático', () => {
    const s = snap2027('2027-12-25');
    expect(s).toMatchObject({ tipoDia: 'finde', holidayName: null, suggestedAmount: 696_000 });
    const marked = snap2027('2027-12-25', 'feriado');
    expect(marked).toMatchObject({ tipoDia: 'feriado', suggestedAmount: 960_000 });
  });
});

describe('Proteção de valores já salvos (snapshot congelado)', () => {
  it('guardia de 2026 criada com feriado automático mantém o snapshot', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-08', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(g).toMatchObject({ tipoDia: 'feriado', rate: 80_000, amount: 960_000 });
  });

  it('guardia de 2027+ marcada como feriado mantém o snapshot sem recálculo', () => {
    const g = createGuardia(
      IPS,
      { date: '2027-12-25', start: '07:00', end: '19:00', holidayOverride: 'feriado' },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(g).toMatchObject({
      tipoDia: 'feriado',
      holidayOverride: 'feriado',
      rate: 80_000,
      amount: 960_000,
    });
    expect(g.amount).toBe(960_000);
  });
});

describe('24h atravessando o corte (31/12/2026 19h → 01/01/2027)', () => {
  it('cada bloco de 12h usa a regra da sua própria data de início', () => {
    const [n, d] = create24h(IPS, '2026-12-31', PY, 'nocturna', fixedClock(), seqIds());
    expect(n.date).toBe('2026-12-31'); // noturno: regra anterior (2026)
    expect(d.date).toBe('2027-01-01'); // diurno: manual (2027)
    expect(n.tipoDia).toBe('semana'); // 31/12 quinta, sem feriado oficial
    expect(d.tipoDia).toBe('semana'); // 01/01 sexta, manual sem marcação
    expect(n.amount).toBe(720_000); // nocturna semana 60k × 12
    expect(d.amount).toBe(600_000); // diurna semana 50k × 12
  });

  it('marcação vale só para o bloco de 31/12; o bloco de 01/01 fica comum (registro separado p/ marcar)', () => {
    const [n, d] = create24h(IPS, '2026-12-31', PY, 'nocturna', fixedClock(), seqIds(), {
      holidayOverride: 'feriado',
    });
    expect(n.tipoDia).toBe('feriado');
    expect(n.amount).toBe(1_080_000); // nocturna feriado 90k × 12
    expect(d.tipoDia).toBe('semana'); // 01/01 manual, sem marcação própria
    expect(d.amount).toBe(600_000);
  });
});
