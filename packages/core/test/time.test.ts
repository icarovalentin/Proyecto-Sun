import { describe, expect, it } from 'vitest';
import {
  addDays,
  crossesMidnight,
  dayOfWeek,
  hoursBetween,
  isIsoDate,
  periodOf,
  todayIn,
  COUNTRIES,
  enabledCountries,
} from '../src';

describe('time', () => {
  it('R2 hours, crossing midnight adds 24 h', () => {
    expect(hoursBetween('07:00', '19:00')).toBe(12);
    expect(hoursBetween('19:00', '07:00')).toBe(12);
    expect(hoursBetween('07:00', '07:00')).toBe(24);
    expect(crossesMidnight('19:00', '07:00')).toBe(true);
    expect(crossesMidnight('07:00', '19:00')).toBe(false);
  });
  it('civil dates without time-zone drift', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(dayOfWeek('2026-12-02')).toBe(3);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(periodOf('2026-11-30')).toBe('2026-11');
  });
  it('today in Asunción', () => {
    // 02:00 UTC on Dec 3 is still Dec 2 in Paraguay (UTC-3)
    expect(todayIn(COUNTRIES.PY.timeZone, new Date('2026-12-03T02:00:00Z'))).toBe('2026-12-02');
  });
});

describe('country config', () => {
  it('only Paraguay is enabled in the MVP', () => {
    expect(enabledCountries().map((c) => c.code)).toEqual(['PY']);
    expect(COUNTRIES.PY).toMatchObject({ locale: 'es-PY', timeZone: 'America/Asuncion' });
    expect(COUNTRIES.PY.currency).toMatchObject({
      code: 'PYG',
      symbol: '₲',
      decimals: 0,
      thousandsSeparator: '.',
    });
  });
});
