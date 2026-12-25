import type { Translator } from '@sun/i18n';

/** Display helpers shared by every Solsticio screen (names as shown in docs/visual-reference). */

const TITLES = new Set(['dr', 'dra', 'lic', 'lcda', 'lcdo', 'prof', 'enf', 'sr', 'sra']);

/** "Dra. Laura Giménez" → "LG" (academic titles are skipped). */
export function initialsFrom(name: string | null | undefined): string {
  const parts = (name ?? '')
    .trim()
    .split(/\s+/)
    .filter((p) => p && !TITLES.has(p.replace(/\./g, '').toLowerCase()));
  const initials = parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  return initials || '☀';
}

const GENERIC_PREFIX =
  /^(hospital|sanatorio|cl[ií]nica|centro m[eé]dico|centro de salud|policl[ií]nica|instituto)(\s+(de|del|de la|de los|de las))?\s+/i;

/** Chip name: "Sanatorio Migone" → "Migone", "Hospital de Clínicas" → "Clínicas", "IPS Ingavi" stays. */
export function shortName(name: string): string {
  const short = name.trim().replace(GENERIC_PREFIX, '');
  return short || name.trim();
}

/** Tightest label (filters, desktop cells): first word of the short name ("IPS Ingavi" → "IPS"). */
export function tinyName(name: string): string {
  return shortName(name).split(/\s+/)[0] ?? name;
}

/** List name: "Hospital de Clínicas" → "H. de Clínicas" (Finanzas, desktop "Por cobrar"). */
export function abbrevName(name: string): string {
  return name.trim().replace(/^Hospital\s+/i, 'H. ');
}

/** Compact million formatter matching desktop cards ("₲ 5,76 M" / "₲ 152,4 M"). */
export function compactMoney(t: Translator, amount: number, decimals = 1): string {
  if (Math.abs(amount) < 1_000_000) return t.money(amount);
  const sym = t
    .money(0)
    .replace(/[\d\s.,-]/g, '')
    .trim();
  const num = new Intl.NumberFormat(t.locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(amount / 1_000_000);
  return `${sym ? `${sym} ` : ''}${num} M`.replace(/ /g, '\u00a0');
}

/** "Noviembre", with the year when it is not the current one: "Noviembre 2025". */
export function monthName(t: Translator, period: string, today: string): string {
  const month = t.date(`${period}-01`, { month: 'long' });
  const label = month.charAt(0).toLocaleUpperCase() + month.slice(1);
  return period.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${period.slice(0, 4)}`;
}
