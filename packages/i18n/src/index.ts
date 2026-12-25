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

/**
 * Replaces `{name}` placeholders and resolves ICU-style plurals:
 * `{count, plural, one {# guardia} other {# guardias}}` (`#` is the number; `=0 {...}` and
 * `zero {...}` also work: Spanish, Portuguese and English have no zero form of their own).
 */
export function interpolate(
  template: string,
  params: Params = {},
  locale: string = 'es-PY',
): string {
  const rules = new Intl.PluralRules(locale);
  let out = '';
  let i = 0;
  while (i < template.length) {
    const start = template.indexOf('{', i);
    if (start < 0) {
      out += template.slice(i);
      break;
    }
    out += template.slice(i, start);
    const head = /^\{(\w+),\s*plural,\s*/.exec(template.slice(start));
    if (!head) {
      const simple = /^\{(\w+)\}/.exec(template.slice(start));
      if (simple) {
        const k = simple[1] as string;
        out += k in params ? String(params[k]) : simple[0];
        i = start + simple[0].length;
      } else {
        out += '{';
        i = start + 1;
      }
      continue;
    }
    const name = head[1] as string;
    let j = start + head[0].length;
    const options: Record<string, string> = {};
    while (j < template.length && template[j] !== '}') {
      const sel = /^\s*(=\d+|\w+)\s*\{/.exec(template.slice(j));
      if (!sel) break;
      j += sel[0].length;
      let depth = 1;
      const bodyStart = j;
      while (j < template.length && depth > 0) {
        if (template[j] === '{') depth++;
        else if (template[j] === '}') depth--;
        j++;
      }
      options[sel[1] as string] = template.slice(bodyStart, j - 1);
      while (template[j] === ' ') j++;
    }
    i = j + 1;
    const n = Number(params[name]);
    const body =
      options[`=${n}`] ??
      (n === 0 ? options.zero : undefined) ??
      options[rules.select(n)] ??
      options.other ??
      '';
    out += interpolate(body.replace(/#/g, String(params[name] ?? '')), params, locale);
  }
  return out;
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

const NBSP = '\u00a0';

/** Builds the translator for a country (its locale and currency come from the config table). */
export function createTranslator(country: CountryCode, locale?: Locale): Translator {
  const cfg = COUNTRIES[country];
  const loc = locale ?? cfg.locale;
  const catalog = catalogFor(loc);
  return {
    locale: loc,
    country,
    t: (key, params) =>
      interpolate(resolveKey(catalog, key) ?? resolveKey(en, key) ?? key, params, loc),
    // No-break space: "₲" never ends a line with its number on the next one.
    money: (amount) => formatMoney(amount, cfg.currency).replace(/ /g, NBSP),
    date: (date, options = { weekday: 'short', day: 'numeric', month: 'short' }) =>
      // Short names without their dot ("24 dic", not "24 dic."), so a sentence never ends in "..".
      new Intl.DateTimeFormat(loc, { ...options, timeZone: 'UTC' })
        .format(new Date(`${date}T12:00:00Z`))
        .replace(/\.(?=[\s,]|$)/g, ''),
  };
}

/** Store / PWA title per language (decision D8). The launcher label is always "Sun". */
export const APP_TITLES: Record<'es' | 'pt' | 'en', string> = {
  es: esPY['app.title'],
  pt: ptBR['app.title'],
  en: en['app.title'],
};
