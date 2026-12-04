import type { CurrencyFormat } from './countries';
import type { Amount } from './types';

function groupThousands(digits: string, sep: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/**
 * Formats an amount stored in minor units. PYG: 1200000 → "₲ 1.200.000".
 * Implemented by hand (not Intl) so the output is identical on every device.
 */
export function formatMoney(amount: Amount, currency: CurrencyFormat): string {
  assertAmount(amount);
  const negative = amount < 0;
  const abs = Math.abs(amount);
  const factor = 10 ** currency.decimals;
  const whole = Math.floor(abs / factor);
  let text = groupThousands(String(whole), currency.thousandsSeparator);
  if (currency.decimals > 0) {
    const minor = String(abs % factor).padStart(currency.decimals, '0');
    text += currency.decimalSeparator + minor;
  }
  return `${negative ? '-' : ''}${currency.symbol}${currency.symbolSpacing}${text}`;
}

/** Formats only the number, without symbol: 1200000 → "1.200.000". */
export function formatNumber(amount: Amount, currency: CurrencyFormat): string {
  const full = formatMoney(Math.abs(amount), currency);
  const body = full.slice(currency.symbol.length + currency.symbolSpacing.length);
  return amount < 0 ? `-${body}` : body;
}

/**
 * Parses what the user typed into minor units. Accepts "1.200.000", "₲ 1.200.000", "1200000".
 * Returns null when the text is not a valid amount for this currency.
 */
export function parseMoney(input: string, currency: CurrencyFormat): Amount | null {
  let s = input.trim();
  if (!s) return null;
  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1).trimStart();
  }
  if (currency.symbol && s.startsWith(currency.symbol)) {
    s = s.slice(currency.symbol.length).trimStart();
    if (!negative && s.startsWith('-')) {
      negative = true;
      s = s.slice(1).trimStart();
    }
  }
  if (!s || /\s/.test(s)) return null;
  const parts = s.split(currency.decimalSeparator);
  if (parts.length > 2 || (parts.length === 2 && currency.decimals === 0)) return null;
  let whole = parts[0] ?? '';
  let minor = '';
  if (parts.length === 2) {
    minor = parts[1] ?? '';
    if (!/^\d+$/.test(minor) || minor.length > currency.decimals) return null;
  }
  if (whole.includes(currency.thousandsSeparator)) {
    const groups = whole.split(currency.thousandsSeparator);
    if (!/^\d{1,3}$/.test(groups[0] ?? '') || groups.slice(1).some((g) => !/^\d{3}$/.test(g)))
      return null;
    whole = groups.join('');
  }
  if (!/^\d+$/.test(whole)) return null;
  const value =
    Number(whole) * 10 ** currency.decimals + Number(minor.padEnd(currency.decimals, '0') || 0);
  if (!Number.isSafeInteger(value)) return null;
  return negative && value !== 0 ? -value : value;
}

/** Rounds a computed value to a whole minor unit (half away from zero). */
export function roundAmount(value: number): Amount {
  return Math.sign(value) * Math.round(Math.abs(value));
}

export function assertAmount(amount: Amount): void {
  if (!Number.isSafeInteger(amount)) {
    throw new Error(`Amount must be an integer in minor units, got ${amount}`);
  }
}

export function sumAmounts(amounts: Iterable<Amount>): Amount {
  let total = 0;
  for (const a of amounts) total += a;
  return total;
}
