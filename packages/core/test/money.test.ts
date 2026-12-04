import { describe, expect, it } from 'vitest';
import { COUNTRIES, formatMoney, formatNumber, parseMoney } from '../src';

const PYG = COUNTRIES.PY.currency;
const BRL = COUNTRIES.BR.currency;
const ARS = COUNTRIES.AR.currency;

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
  it('round trips formatted and ungrouped amounts for all configured currencies', () => {
    for (const currency of [PYG, BRL, ARS]) {
      for (const value of [0, 1, 12, 123_450, 1_200_000, -50_000, Number.MAX_SAFE_INTEGER]) {
        expect(parseMoney(formatMoney(value, currency), currency)).toBe(value);
        expect(parseMoney(formatNumber(value, currency), currency)).toBe(value);
      }
    }
    expect(parseMoney('₲ -1.000', PYG)).toBe(-1000);
    expect(parseMoney('R$ 1234,5', BRL)).toBe(123450);
    expect(parseMoney('$ 1.234,56', ARS)).toBe(123456);
    expect(Object.is(parseMoney('-0', PYG), -0)).toBe(false);
    expect(Object.is(parseMoney('-R$ 0,00', BRL), -0)).toBe(false);
  });
  it('rejects malformed groups, separators, misplaced symbols and unsafe values', () => {
    for (const value of ['10.5', '1..000', '.123', '1.', '1234.567', '1.23.456', '1.000.']) {
      expect(parseMoney(value, PYG), value).toBeNull();
    }
    for (const value of ['1,', ',1', '1,2,3', '1,,2', '1.234,', '1.23,45', '1,2.000']) {
      expect(parseMoney(value, BRL), value).toBeNull();
    }
    for (const value of ['1₲', '1₲2', '₲₲1', '1 2', '--1', '+1', '-₲-1', '₲ 1 ₲']) {
      expect(parseMoney(value, PYG), value).toBeNull();
    }
    expect(parseMoney('9007199254740992', PYG)).toBeNull();
    expect(parseMoney('90071992547409,92', BRL)).toBeNull();
  });
  it('rejects non-integer amounts', () => {
    expect(() => formatMoney(1.5, PYG)).toThrow();
  });
});
