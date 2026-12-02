import {
  COUNTRIES,
  formatMoney,
  type Amount,
  type CountryCode,
  type IsoDate,
  type Locale,
} from '@sun/core';
import { en } from './en';
import { esPY, type Catalog, type MessageKey } from './es-PY';
import { ptBR } from './pt-BR';

export type { Catalog, MessageKey };
export { esPY, ptBR, en };

const CATALOGS: Record<Locale, Catalog> = {
  'es-PY': esPY,
  // es-AR shares the voseo catalog until Argentina is enabled
  'es-AR': esPY,
  'pt-BR': ptBR,
  en,
};

export function catalogFor(locale: Locale): Catalog {
  return CATALOGS[locale];
}

export type Params = Record<string, string | number>;

export function interpolate(template: string, params: Params = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/**
 * Validation keys from @sun/core can carry a suffix (e.g. `error.institution.rateInvalid.nocturna.finde`).
 * The longest known prefix is used.
 */
function resolveKey(catalog: Catalog, key: string): string | undefined {
  let k = key;
  while (k) {
    if (k in catalog) return catalog[k as MessageKey];
    const dot = k.lastIndexOf('.');
    if (dot < 0) break;
    k = k.slice(0, dot);
  }
  return undefined;
}

export interface Translator {
  locale: Locale;
  country: CountryCode;
  t(key: MessageKey | (string & {}), params?: Params): string;
  money(amount: Amount): string;
  /** Short date like "mar 8 dic". */
  date(date: IsoDate, options?: Intl.DateTimeFormatOptions): string;
}

/** Builds the translator for a country (its locale and currency come from the config table). */
export function createTranslator(country: CountryCode, locale?: Locale): Translator {
  const cfg = COUNTRIES[country];
  const loc = locale ?? cfg.locale;
  const catalog = catalogFor(loc);
  return {
    locale: loc,
    country,
    t: (key, params) => interpolate(resolveKey(catalog, key) ?? resolveKey(en, key) ?? key, params),
    money: (amount) => formatMoney(amount, cfg.currency),
    date: (date, options = { weekday: 'short', day: 'numeric', month: 'short' }) =>
      new Intl.DateTimeFormat(loc, { ...options, timeZone: 'UTC' }).format(
        new Date(`${date}T12:00:00Z`),
      ),
  };
}

/** Store / PWA title per language (decision D8). The launcher label is always "Sun". */
export const APP_TITLES: Record<'es' | 'pt' | 'en', string> = {
  es: esPY['app.title'],
  pt: ptBR['app.title'],
  en: en['app.title'],
};
