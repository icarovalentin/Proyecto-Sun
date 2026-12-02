import { describe, expect, it } from 'vitest';
import { COUNTRIES, formatMoney, formatNumber, parseMoney } from '../src';

const PYG = COUNTRIES.PY.currency;
const BRL = COUNTRIES.BR.currency;

describe('money', () => {
  it('PYG: ₲ 1.200.000, no decimals, dot thousands', () => {
    expect(formatMoney(1_200_000, PYG)).toBe('₲ 1.200.000');
    expect(formatMoney(0, PYG)).toBe('₲ 0');
    expect(formatMoney(2_040_000, PYG)).toBe('₲ 2.040.000');
    expect(formatMoney(-50_000, PYG)).toBe('-₲ 50.000');
    expect(formatNumber(600_000, PYG)).toBe('600.000');
  });
  it('BRL keeps two decimals in minor units', () => {
    expect(formatMoney(123_456, BRL)).toBe('R$ 1.234,56');
  });
  it('parses what the user types', () => {
    expect(parseMoney('1.200.000', PYG)).toBe(1_200_000);
    expect(parseMoney('₲ 600.000', PYG)).toBe(600_000);
    expect(parseMoney('600000', PYG)).toBe(600_000);
    expect(parseMoney('12,5', PYG)).toBeNull();
    expect(parseMoney('abc', PYG)).toBeNull();
    expect(parseMoney('', PYG)).toBeNull();
    expect(parseMoney('1.234,5', BRL)).toBe(123_450);
  });
  it('rejects non-integer amounts', () => {
    expect(() => formatMoney(1.5, PYG)).toThrow();
  });
});
