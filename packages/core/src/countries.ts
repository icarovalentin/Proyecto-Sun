/**
 * Country configuration. Language, currency, number format, time zone, weekend and
 * holiday rules all come from this table, never from strings in the screens.
 * Adding a country = one entry here + its holiday rules + a message catalog.
 */
export type CountryCode = 'PY' | 'BR' | 'AR';
export type Locale = 'es-PY' | 'pt-BR' | 'es-AR' | 'en';

export interface CurrencyFormat {
  code: string;
  symbol: string;
  /** Digits in the minor unit. PYG = 0. */
  decimals: number;
  thousandsSeparator: string;
  decimalSeparator: string;
  /** Text between symbol and number. */
  symbolSpacing: string;
}

export interface CountryConfig {
  code: CountryCode;
  /** Message key for the country name; resolved by the app's catalog. */
  nameKey: string;
  locale: Locale;
  currency: CurrencyFormat;
  timeZone: string;
  /** Days of week treated as weekend (0 = Sunday). */
  weekendDays: readonly number[];
  /** Disabled countries show as "próximamente" and cannot be selected. */
  enabled: boolean;
}

export const COUNTRIES: Readonly<Record<CountryCode, CountryConfig>> = {
  PY: {
    code: 'PY',
    nameKey: 'country.PY',
    locale: 'es-PY',
    currency: {
      code: 'PYG',
      symbol: '₲',
      decimals: 0,
      thousandsSeparator: '.',
      decimalSeparator: ',',
      symbolSpacing: ' ',
    },
    timeZone: 'America/Asuncion',
    weekendDays: [0, 6],
    enabled: true,
  },
  BR: {
    code: 'BR',
    nameKey: 'country.BR',
    locale: 'pt-BR',
    currency: {
      code: 'BRL',
      symbol: 'R$',
      decimals: 2,
      thousandsSeparator: '.',
      decimalSeparator: ',',
      symbolSpacing: ' ',
    },
    timeZone: 'America/Sao_Paulo',
    weekendDays: [0, 6],
    enabled: false,
  },
  AR: {
    code: 'AR',
    nameKey: 'country.AR',
    locale: 'es-AR',
    currency: {
      code: 'ARS',
      symbol: '$',
      decimals: 2,
      thousandsSeparator: '.',
      decimalSeparator: ',',
      symbolSpacing: ' ',
    },
    timeZone: 'America/Argentina/Buenos_Aires',
    weekendDays: [0, 6],
    enabled: false,
  },
};

export const DEFAULT_COUNTRY: CountryCode = 'PY';

export function getCountry(code: CountryCode): CountryConfig {
  return COUNTRIES[code];
}

export function enabledCountries(): CountryConfig[] {
  return Object.values(COUNTRIES).filter((c) => c.enabled);
}

export function isCountryCode(value: string): value is CountryCode {
  return Object.prototype.hasOwnProperty.call(COUNTRIES, value);
}
