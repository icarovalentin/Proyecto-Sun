import { describe, expect, it } from 'vitest';
import { easterSunday, holidayLookup, paraguayHolidays, resolveHolidays } from '../src';

describe('Easter (Meeus/Jones/Butcher)', () => {
  it.each([
    [2024, '2024-03-31'],
    [2025, '2025-04-20'],
    [2026, '2026-04-05'],
    [2027, '2027-03-28'],
    [2028, '2028-04-16'],
    [2038, '2038-04-25'],
  ])('%i → %s', (y, d) => expect(easterSunday(y)).toBe(d));
});

describe('R13 Paraguay holidays', () => {
  it('Semana Santa 2026: Jueves 2/4, Viernes 3/4', () => {
    const l = holidayLookup('PY');
    expect(l('2026-04-02')).toBe('Jueves Santo');
    expect(l('2026-04-03')).toBe('Viernes Santo');
    expect(l('2026-04-04')).toBeNull();
  });
  it('has the 11 fixed dates + 2 movable', () => {
    const list = paraguayHolidays(2027);
    expect(list).toHaveLength(13);
    expect(list).toContainEqual({
      date: '2027-06-20',
      name: 'Día de la Jura de la Constitución Nacional',
      kind: 'fixed',
    });
    expect(list.map((h) => h.date)).toContain('2027-05-14');
    expect(list.map((h) => h.date)).toContain('2027-05-15');
    expect(list.filter((h) => h.kind === 'movable').map((h) => h.date)).toEqual([
      '2027-03-25',
      '2027-03-26',
    ]);
  });
});

describe('editable holiday table', () => {
  it('rows for a year replace the built-in rules (decree moves a holiday)', () => {
    const table = [
      {
        countryCode: 'PY' as const,
        date: '2027-06-14',
        name: 'Paz del Chaco (trasladado)',
        kind: 'decree' as const,
      },
      { countryCode: 'PY' as const, date: '2027-01-01', name: 'Año Nuevo', kind: 'fixed' as const },
    ];
    const l = holidayLookup('PY', table);
    expect(l('2027-06-14')).toBe('Paz del Chaco (trasladado)');
    expect(l('2027-06-12')).toBeNull();
    // other years still use the rules
    expect(l('2028-06-12')).toBe('Paz del Chaco');
  });
  it('deleted rows are ignored', () => {
    const rows = resolveHolidays('PY', 2027, [
      { countryCode: 'PY', date: '2027-01-01', name: 'Año Nuevo', kind: 'fixed' },
      {
        countryCode: 'PY',
        date: '2027-12-31',
        name: 'x',
        kind: 'decree',
        deletedAt: '2027-01-02T00:00:00Z',
      },
    ]);
    expect(rows.map((r) => r.date)).toEqual(['2027-01-01']);
  });
  it('disabled countries have no holidays yet', () => {
    expect(resolveHolidays('BR', 2026)).toEqual([]);
  });
});
