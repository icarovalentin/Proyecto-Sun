import { describe, expect, it } from 'vitest';
import { calculateTipoDia, paraguayHolidays, type HolidayRow } from '../src';

/**
 * Decisão de 17/12/2026 (Claude, por delegação do Icaro): os cinco decretos especiais de 2026
 * (traslados de 1/3, 20/6 e 29/9 e feriados extras de 30/6 e 7/12) não entram na tabela de
 * feriados. Os Decretos 6215 e 6280 excluem os serviços médicos de urgência, e o Registro já deixa
 * marcar cada guardia como feriado ou não. Ver docs/feriados-revisao-anual.md.
 */

const LEGAL_2026: HolidayRow[] = paraguayHolidays(2026).map((h) => ({
  countryCode: 'PY',
  date: h.date,
  name: h.name,
  kind: h.kind,
}));

const TABLES: Array<[label: string, table: HolidayRow[]]> = [
  ['sem tabela remota', []],
  ['com a tabela publicada de 2026', LEGAL_2026],
];

describe.each(TABLES)('Decretos especiais de 2026 (%s)', (_label, table) => {
  it('as datas dos decretos não viram feriado sozinhas', () => {
    for (const date of ['2026-03-02', '2026-06-22', '2026-06-30', '2026-09-28', '2026-12-07']) {
      expect(calculateTipoDia('PY', 2026, table, date)).toBe('semana');
    }
  });

  it('as datas da lei continuam como feriado', () => {
    expect(calculateTipoDia('PY', 2026, table, '2026-06-20')).toBe('feriado');
    expect(calculateTipoDia('PY', 2026, table, '2026-09-29')).toBe('feriado');
    expect(calculateTipoDia('PY', 2026, table, '2026-12-08')).toBe('feriado');
  });

  it('o usuário marca a guardia como feriado ou não, dia a dia', () => {
    expect(calculateTipoDia('PY', 2026, table, '2026-12-07', null, 'feriado')).toBe('feriado');
    expect(calculateTipoDia('PY', 2026, table, '2026-09-29', null, 'no_feriado')).toBe('semana');
    expect(calculateTipoDia('PY', 2026, table, '2026-06-20', null, 'no_feriado')).toBe('finde');
  });
});
