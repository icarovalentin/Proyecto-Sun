import { describe, expect, it } from 'vitest';
import { escapeCsvCell, exportCobrosCsv, exportGuardiasCsv, type CsvExportData } from '../src';
import type { Batch, Cobro, Guardia, Institution } from '../src';

const institution = (id: string, name: string): Pick<Institution, 'id' | 'name'> => ({ id, name });

function guardia(overrides: Partial<Guardia> = {}): Guardia {
  return {
    id: 'g-1',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    institutionId: 'inst-1',
    date: '2026-12-05',
    start: '07:00',
    end: '19:00',
    jornada: 'diurna',
    tipoDia: 'semana',
    holidayName: null,
    hours: 12,
    rate: 100_000,
    suggestedAmount: 1_200_000,
    amount: 1_234_567,
    amountIsManual: false,
    note: '',
    tipo: 'regular',
    ...overrides,
  };
}

function batch(overrides: Partial<Batch> = {}): Batch {
  return {
    key: 'inst-1|2026-11',
    institutionId: 'inst-1',
    period: '2026-11',
    guardias: [],
    count: 2,
    hours: 24,
    total: 2_400_000,
    cobro: null,
    received: null,
    pagos: [],
    paidSoFar: 0,
    dueDate: '2026-12-05',
    status: 'pendiente',
    daysOverdue: 0,
    daysUntilDue: 0,
    ...overrides,
  };
}

const data: CsvExportData = {
  guardias: [
    guardia({
      note: '=SUM(A1:A2); "nota"\nsegunda',
      date: '2026-12-05',
      holidayName: 'Día de la Virgen',
    }),
    guardia({ id: 'g-2', date: '2027-01-02', institutionId: 'inst-2', amount: 90_000 }),
    guardia({ id: 'deleted', date: '2026-12-06', deletedAt: '2026-12-07T00:00:00.000Z' }),
  ],
  batches: [batch(), batch({ key: 'inst-2|2026-12', institutionId: 'inst-2', period: '2026-12' })],
  institutions: [institution('inst-1', '+Hospital Ñandutí'), institution('inst-2', 'IPS Dos')],
};

describe('CSV guardias export', () => {
  it.each(['=SUM(A1)', '+cmd', '-cmd', '@cmd', '\tcmd', '\rcmd'])(
    'prefixes formula-like text %j with an apostrophe',
    (value) => {
      const normalized = value.replace(/\r\n?|\n/g, '\r\n');
      expect(escapeCsvCell(value)).toContain(`'${normalized}`);
    },
  );

  it('writes UTF-8 BOM, Spanish headers, CRLF, accents, ₲ and formula-safe cells', () => {
    const file = exportGuardiasCsv(data, { range: 'month', period: '2026-12' });
    expect(file.filename).toBe('sun-guardias-2026-12.csv');
    expect(file.rowCount).toBe(1);
    expect(file.content.startsWith('\uFEFF')).toBe(true);
    expect(file.content).toContain(
      'Fecha;Institución;Jornada;Tipo;Inicio;Fin;Horas;Feriado;Monto (₲);Estado cobro;Notas',
    );
    expect(file.content).toContain("'+Hospital Ñandutí");
    expect(file.content).toContain('"\'=SUM(A1:A2); ""nota""\r\nsegunda"');
    expect(file.content).toContain('₲ 1.234.567');
    expect(file.content).toContain('Día de la Virgen');
    expect(file.content).toContain('\r\n');
    expect(file.content.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it('writes hours with a decimal comma and no float noise', () => {
    const guardias = exportGuardiasCsv(
      { ...data, guardias: [guardia({ hours: 7.5 })] },
      { range: 'all' },
    );
    expect(guardias.content).toContain(';19:00;7,5;');
    const cobros = exportCobrosCsv(
      { ...data, batches: [batch({ hours: 0.1 + 0.2 })] },
      { range: 'all' },
    );
    expect(cobros.content).toContain(';2;0,3;');
  });

  it('filters by year and optional institution while excluding deleted guardias', () => {
    const file = exportGuardiasCsv(data, { range: 'year', year: '2027', institutionId: 'inst-2' });
    expect(file.filename).toBe('sun-guardias-2027.csv');
    expect(file.rowCount).toBe(1);
    expect(file.content).toContain('2027-01-02');
    expect(file.content).not.toContain('2026-12-05');
  });

  it('exports all active guardias with a deterministic date/start/id order', () => {
    const file = exportGuardiasCsv(
      {
        ...data,
        guardias: [
          guardia({ id: 'z', date: '2026-12-06' }),
          guardia({ id: 'a', date: '2026-12-05' }),
        ],
      },
      { range: 'all' },
    );
    expect(file.filename).toBe('sun-guardias-todo.csv');
    expect(file.rowCount).toBe(2);
    expect(file.content.indexOf('2026-12-05')).toBeLessThan(file.content.indexOf('2026-12-06'));
  });
});

describe('CSV cobros export', () => {
  it('exports batch rows with status, due date, paid date and filter', () => {
    const paid: Cobro = {
      id: 'c-1',
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
      deletedAt: null,
      institutionId: 'inst-2',
      period: '2026-12',
      paidOn: '2027-01-03',
      amountReceived: 2_300_000,
      note: 'Recibido',
    };
    const file = exportCobrosCsv(
      {
        ...data,
        batches: [
          batch({ status: 'atrasado', daysOverdue: 4 }),
          batch({
            key: 'inst-2|2026-12',
            institutionId: 'inst-2',
            period: '2026-12',
            cobro: paid,
            status: 'cobrado',
            received: 2_300_000,
          }),
        ],
      },
      { range: 'year', year: '2026', institutionId: 'inst-2' },
    );
    expect(file.filename).toBe('sun-cobros-2026.csv');
    expect(file.rowCount).toBe(1);
    expect(file.content).toContain(
      'Período;Institución;Guardias;Horas;Monto total (₲);Vencimiento;Estado;Fecha de cobro',
    );
    expect(file.content).toContain(
      '2026-12;IPS Dos;2;24;₲ 2.400.000;2026-12-05;cobrado;2027-01-03',
    );
    expect(file.content).not.toContain('atrasado');
  });

  it('uses Todo for the all-range filename and returns zero rows for an empty filter', () => {
    const file = exportCobrosCsv(data, { range: 'month', period: '2025-01' });
    expect(file.filename).toBe('sun-cobros-2025-01.csv');
    expect(file.rowCount).toBe(0);
    expect(file.content.split('\r\n')).toHaveLength(1);
    expect(exportCobrosCsv(data, { range: 'all' }).filename).toBe('sun-cobros-todo.csv');
  });
});
