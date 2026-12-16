import { describe, expect, it } from 'vitest';
import {
  calculateTipoDia,
  isTariffBlocked,
  isWeekend,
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

/** Diurna 12 h suggestion for the manual day type (no automatic holiday detection). */
function expectedFor(date: IsoDate, override: 'feriado' | 'no_feriado' | null) {
  const tipoDia = override === 'feriado' ? 'feriado' : isWeekend(date) ? 'finde' : 'semana';
  const rate = RATES.diurna[tipoDia]!;
  return { tipoDia, rate, suggestedAmount: rate * 12 };
}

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

describe('Feriado manual — snapshotV5 nunca bloqueia por incerteza', () => {
  const incompleteTransfer: HolidayRow[] = [
    activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
  ];

  it('data antes incerta lança normalmente, sem tarifa de feriado automática', () => {
    const s = snap({ date: '2027-06-12', table: incompleteTransfer });
    expect(s).toMatchObject({ ...expectedFor('2027-06-12', null), holidayName: null });
    expect(s.amountIsManual).toBe(false);
  });

  it('valor manual é preservado sem bloqueio', () => {
    const s = snap({ date: '2027-06-12', table: incompleteTransfer, manualAmount: 700_000 });
    expect(s).toMatchObject({ amount: 700_000, amountIsManual: true });
  });

  it('no_feriado segue fim de semana/dia útil, sem bloqueio', () => {
    const s = snap({
      date: '2027-06-12',
      table: incompleteTransfer,
      holidayOverride: 'no_feriado',
    });
    expect(s).toMatchObject({ ...expectedFor('2027-06-12', 'no_feriado'), holidayName: null });
  });

  it('marcação explícita feriado aplica tarifa de feriado', () => {
    const s = snap({ date: '2027-06-12', table: incompleteTransfer, holidayOverride: 'feriado' });
    expect(s).toMatchObject({ tipoDia: 'feriado', rate: 80_000, suggestedAmount: 960_000 });
  });

  it('isTariffBlocked é falso e calculateTipoDia nunca retorna bloqueado', () => {
    expect(isTariffBlocked(PY, YEAR, incompleteTransfer, '2027-06-12')).toBe(false);
    expect(calculateTipoDia(PY, YEAR, incompleteTransfer, '2027-06-12')).toBe(
      expectedFor('2027-06-12', null).tipoDia,
    );
  });
});

describe('Feriado manual — carga parcial e calendário validado não mudam a tarifa', () => {
  const page1: HolidayRow[] = [
    activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
  ];
  const page2: HolidayRow[] = [
    ...page1,
    deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
  ];

  it('página 1 e página 2 produzem a mesma tarifa sem marcação (sem bloqueio)', () => {
    expect(snap({ date: '2027-06-12', table: page1 })).toMatchObject(
      expectedFor('2027-06-12', null),
    );
    expect(snap({ date: '2027-06-12', table: page2 })).toMatchObject(
      expectedFor('2027-06-12', null),
    );
  });

  it('calendário validado completo não cria feriado automático sem marcação', () => {
    const validated = calendar([
      { date: '2027-01-01', name: 'Año Nuevo', kind: 'fixed' },
      { date: '2027-06-12', name: 'Paz del Chaco (original)', kind: 'fixed' },
    ]);
    const s = snap({ date: '2027-06-12', table: page1, validatedCalendar: validated });
    expect(s).toMatchObject({ ...expectedFor('2027-06-12', null), holidayName: null });
  });
});

describe('Feriado manual — feriado oficial só com marcação explícita', () => {
  it('25/12/2027 (Navidad) sem marcação paga fim de semana', () => {
    const s = snap({ date: '2027-12-25', table: [] });
    expect(s).toMatchObject({ ...expectedFor('2027-12-25', null), holidayName: null });
  });

  it('25/12/2027 marcado como feriado paga feriado e mostra o nome oficial', () => {
    const s = snap({ date: '2027-12-25', table: [], holidayOverride: 'feriado' });
    expect(s).toMatchObject({
      tipoDia: 'feriado',
      holidayName: 'Navidad',
      rate: 80_000,
      suggestedAmount: 960_000,
    });
  });

  it('exclusão/transferência na tabela não alteram a tarifa sem marcação', () => {
    const table: HolidayRow[] = [deletedRow('2027-12-08', 'Virgen de Caacupé', 'fixed')];
    expect(snap({ date: '2027-12-08', table })).toMatchObject(expectedFor('2027-12-08', null));
    expect(calculateTipoDia(PY, YEAR, table, '2027-01-01')).toBe(
      expectedFor('2027-01-01', null).tipoDia,
    );
  });

  it('duas entradas na mesma data não criam feriado automático sem marcação', () => {
    const table: HolidayRow[] = [
      activeRow('2027-06-14', 'Trasladado', 'decree'),
      activeRow('2027-06-14', 'Otro', 'decree'),
    ];
    const s = snap({ date: '2027-06-14', table });
    expect(s).toMatchObject({ ...expectedFor('2027-06-14', null), holidayName: null });
  });
});
