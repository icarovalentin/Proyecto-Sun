import { describe, expect, it } from 'vitest';
import {
  calculateTipoDia,
  resolveHolidaysWithTransferContract,
  snapshotV5,
  type HolidayRow,
  type IsoDate,
  type Rates,
  type ValidatedCalendar,
} from '../src';

const PY = 'PY' as const;
const YEAR = 2027;

const RATES: Rates = {
  diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
  nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
};

function activeRow(
  date: IsoDate,
  name: string,
  kind: 'fixed' | 'movable' | 'decree',
  previousDate?: IsoDate | null,
): HolidayRow {
  return { countryCode: PY, date, name, kind, deletedAt: null, previousDate: previousDate ?? null };
}

function deletedRow(
  date: IsoDate,
  name: string,
  kind: 'fixed' | 'movable' | 'decree',
  previousDate?: IsoDate | null,
): HolidayRow {
  return {
    countryCode: PY,
    date,
    name,
    kind,
    deletedAt: '2026-12-01T00:00:00.000Z',
    previousDate: previousDate ?? null,
  };
}

function calendar(
  entries: { date: IsoDate; name: string; kind: 'fixed' | 'decree' }[],
): ValidatedCalendar {
  const now = '2026-12-01T00:00:00.000Z';
  return {
    id: 'vc-2027',
    userId: 'test-user',
    version: 'v2027',
    year: YEAR,
    country: PY,
    entries,
    isComplete: true,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

function snap({
  date,
  table,
  validatedCalendar = null,
  manualAmount,
  holidayOverride = null,
}: {
  date: IsoDate;
  table: readonly HolidayRow[];
  validatedCalendar?: ValidatedCalendar | null;
  manualAmount?: number;
  holidayOverride?: 'feriado' | 'no_feriado' | null;
}) {
  return snapshotV5({
    institution: { id: 'inst-1', rates: RATES },
    shift: { date, start: '07:00', end: '19:00', holidayOverride },
    holidayTable: table,
    validatedCalendar,
    manualAmount,
    country: PY,
  });
}

describe('Política de tarifa sobre datas incertas (snapshotV5)', () => {
  const incompleteTransfer: HolidayRow[] = [
    activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
  ];

  it('lança em data incerta e não devolve tarifa alguma', () => {
    expect(() => snap({ date: '2027-06-12', table: incompleteTransfer })).toThrow(
      'Tarifa bloqueada',
    );
  });

  it('valor manual não destrava a data incerta', () => {
    expect(() =>
      snap({ date: '2027-06-12', table: incompleteTransfer, manualAmount: 700_000 }),
    ).toThrow('Tarifa bloqueada');
  });

  it('override manual não destrava a data incerta', () => {
    expect(() =>
      snap({ date: '2027-06-12', table: incompleteTransfer, holidayOverride: 'no_feriado' }),
    ).toThrow('Tarifa bloqueada');
  });

  it('calendário validado completo resolve a incerteza e a tarifa volta normal', () => {
    const validated = calendar([
      { date: '2027-01-01', name: 'Año Nuevo', kind: 'fixed' },
      { date: '2027-06-12', name: 'Paz del Chaco (original)', kind: 'fixed' },
    ]);
    const s = snap({ date: '2027-06-12', table: incompleteTransfer, validatedCalendar: validated });
    expect(s).toMatchObject({
      tipoDia: 'feriado',
      holidayName: 'Paz del Chaco (original)',
      rate: 80_000,
      suggestedAmount: 960_000,
      amount: 960_000,
      amountIsManual: false,
    });
  });
});

describe('Política de tarifa na carga parcial (sem a marca de exclusão ainda)', () => {
  const page1: HolidayRow[] = [
    activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
  ];
  const page2: HolidayRow[] = [
    ...page1,
    deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
  ];

  it('página 1 não sugere finde automático nem feriado: bloqueia', () => {
    expect(calculateTipoDia(PY, YEAR, page1, '2027-06-12')).toBe('bloqueado');
    expect(() => snap({ date: '2027-06-12', table: page1 })).toThrow('Tarifa bloqueada');
  });

  it('página 2 (tombstone chega) resolve e a tarifa passa a finde', () => {
    expect(calculateTipoDia(PY, YEAR, page2, '2027-06-12')).toBe('finde');
    const s = snap({ date: '2027-06-12', table: page2 });
    expect(s).toMatchObject({
      tipoDia: 'finde',
      holidayName: null,
      rate: 58_000,
      suggestedAmount: 696_000,
    });
  });

  it('dados legados sem marca de transferência não inventam incerteza', () => {
    const legacy: HolidayRow[] = [activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree')];
    expect(calculateTipoDia(PY, YEAR, legacy, '2027-06-12')).toBe('feriado');
    expect(snap({ date: '2027-06-12', table: legacy })).toMatchObject({
      tipoDia: 'feriado',
      holidayName: 'Paz del Chaco',
    });
  });
});

describe('Exclusão e transferência: tarifa de uma data por vez', () => {
  it('exclusão simples muda só a data excluída e preserva as demais', () => {
    const table: HolidayRow[] = [deletedRow('2027-12-08', 'Virgen de Caacupé', 'fixed')];

    expect(snap({ date: '2027-12-08', table })).toMatchObject({
      tipoDia: 'semana',
      holidayName: null,
      rate: 50_000,
      suggestedAmount: 600_000,
    });
    expect(snap({ date: '2027-12-25', table })).toMatchObject({
      tipoDia: 'feriado',
      holidayName: 'Navidad',
      rate: 80_000,
      suggestedAmount: 960_000,
    });
    expect(calculateTipoDia(PY, YEAR, table, '2027-01-01')).toBe('feriado');
    expect(calculateTipoDia(PY, 2028, table, '2028-12-08')).toBe('feriado');
  });

  it('transferência confirmada deixa tarifa de feriado em uma única data', () => {
    const table: HolidayRow[] = [
      deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
      activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
    ];
    const pair = resolveHolidaysWithTransferContract(PY, YEAR, table).entries.filter(
      (entry) => entry.date === '2027-06-12' || entry.date === '2027-06-14',
    );
    expect(pair.map((entry) => entry.date)).toEqual(['2027-06-14']);

    expect(snap({ date: '2027-06-12', table })).toMatchObject({
      tipoDia: 'finde',
      holidayName: null,
      suggestedAmount: 696_000,
    });
    expect(snap({ date: '2027-06-14', table })).toMatchObject({
      tipoDia: 'feriado',
      holidayName: 'Paz del Chaco (trasladado)',
      suggestedAmount: 960_000,
    });
  });

  it('duas entradas na mesma data pagam uma única tarifa de feriado', () => {
    const table: HolidayRow[] = [
      activeRow('2027-06-14', 'Trasladado', 'decree'),
      activeRow('2027-06-14', 'Otro', 'decree'),
    ];
    const s = snap({ date: '2027-06-14', table });
    expect(s.tipoDia).toBe('feriado');
    expect(s.rate).toBe(80_000);
    expect(s.suggestedAmount).toBe(960_000);
    expect(s.holidayName).toBe('Trasladado · Otro');
  });
});
