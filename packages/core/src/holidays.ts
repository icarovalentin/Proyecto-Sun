import type { CountryCode } from './countries';
import { addDays, makeDate } from './time';
import type { HolidayLookup, IsoDate } from './types';

export type HolidayKind = 'fixed' | 'movable' | 'decree';

export interface HolidayEntry {
  date: IsoDate;
  name: string;
  kind: HolidayKind;
}

/** Easter Sunday (Gregorian), Meeus/Jones/Butcher algorithm. */
export function easterSunday(year: number): IsoDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return makeDate(year, month, day);
}

const PY_FIXED: ReadonlyArray<[month: number, day: number, name: string]> = [
  [1, 1, 'Año Nuevo'],
  [3, 1, 'Día de los Héroes'],
  [5, 1, 'Día de los Trabajadores'],
  [5, 14, 'Independencia Nacional'],
  [5, 15, 'Independencia Nacional'],
  [6, 12, 'Paz del Chaco'],
  [8, 15, 'Fundación de Asunción'],
  [9, 29, 'Victoria de Boquerón'],
  [12, 8, 'Virgen de Caacupé'],
  [12, 25, 'Navidad'],
];

/** R13: Paraguay default holidays for a year: fixed dates + Holy Thursday and Good Friday. */
export function paraguayHolidays(year: number): HolidayEntry[] {
  const easter = easterSunday(year);
  const list: HolidayEntry[] = PY_FIXED.map(([m, d, name]) => ({
    date: makeDate(year, m, d),
    name,
    kind: 'fixed',
  }));
  list.push(
    { date: addDays(easter, -3), name: 'Jueves Santo', kind: 'movable' },
    { date: addDays(easter, -2), name: 'Viernes Santo', kind: 'movable' },
  );
  return list.sort((x, y) => x.date.localeCompare(y.date));
}

const RULES: Record<CountryCode, (year: number) => HolidayEntry[]> = {
  PY: paraguayHolidays,
  BR: () => [],
  AR: () => [],
};

/** Built-in holidays, used offline and before the remote table has rows for that year. */
export function defaultHolidays(country: CountryCode, year: number): HolidayEntry[] {
  return RULES[country](year);
}

/** A row of the editable holiday table (Supabase `holidays`), possibly soft-deleted. */
export interface HolidayRow {
  countryCode: CountryCode;
  date: IsoDate;
  name: string;
  kind: HolidayKind;
  deletedAt?: string | null;
}

/**
 * Holidays for a year. When the editable table has any row for that country and year it is
 * the full truth for the year (it can move or remove a holiday by decree); otherwise the
 * built-in rules apply. Deleted rows count as "the year is reviewed" but add no holiday.
 */
export function resolveHolidays(
  country: CountryCode,
  year: number,
  table: readonly HolidayRow[] = [],
): HolidayEntry[] {
  const prefix = `${year}-`;
  const rows = table.filter((r) => r.countryCode === country && r.date.startsWith(prefix));
  if (rows.length === 0) return defaultHolidays(country, year);
  return rows
    .filter((r) => !r.deletedAt)
    .map(({ date, name, kind }) => ({ date, name, kind }))
    .sort((x, y) => x.date.localeCompare(y.date));
}

/** Builds a cached lookup function over any years asked for. */
export function holidayLookup(
  country: CountryCode,
  table: readonly HolidayRow[] = [],
): HolidayLookup {
  const cache = new Map<number, Map<IsoDate, string>>();
  return (date) => {
    const year = Number(date.slice(0, 4));
    let byDate = cache.get(year);
    if (!byDate) {
      byDate = new Map();
      for (const h of resolveHolidays(country, year, table)) {
        const prev = byDate.get(h.date);
        byDate.set(h.date, prev ? `${prev} · ${h.name}` : h.name);
      }
      cache.set(year, byDate);
    }
    return byDate.get(date) ?? null;
  };
}
