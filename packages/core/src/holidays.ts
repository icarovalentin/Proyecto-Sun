import type { CountryCode } from './countries';
import { addDays, dayOfWeek, makeDate } from './time';
import type {
  HolidayLookup,
  IsoDate,
  TipoDiaOuBloqueado,
  HolidayRow,
  HolidayEntry,
  ValidatedCalendar,
  ResolveHolidaysResult,
  HolidayOverride,
} from './types';

// Re-export V5 types for consumers
export type {
  TipoDiaOuBloqueado,
  HolidayRow,
  HolidayEntry,
  HolidayKind,
  ValidatedCalendar,
  ResolveHolidaysResult,
  HolidayOverride,
} from './types';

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

/** Ley 7544/2025, art. 1; official transfers are applied through holiday rows. */
const PY_FIXED: ReadonlyArray<[month: number, day: number, name: string]> = [
  [1, 1, 'Año Nuevo'],
  [3, 1, 'Día de los Héroes'],
  [5, 1, 'Día de los Trabajadores'],
  [5, 14, 'Independencia Nacional'],
  [5, 15, 'Independencia Nacional'],
  [6, 12, 'Paz del Chaco'],
  [6, 20, 'Día de la Jura de la Constitución Nacional'],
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

/**
 * Corte inclusivo (decisão do usuário 16/12/2026) pela data LOCAL do plantão.
 * Até 2026-12-31 preserva a regra anterior (detecção automática pelo calendário + bloqueio por
 * incerteza). A partir de 2027-01-01 o feriado é manual: só com marcação explícita, sem bloqueio.
 */
export const MANUAL_HOLIDAY_CUTOFF: IsoDate = '2027-01-01';

/** True para datas locais >= 2027-01-01 (feriado manual); false preserva a regra automática anterior. */
export function isManualHolidayDate(date: IsoDate): boolean {
  return date >= MANUAL_HOLIDAY_CUTOFF;
}

/** Built-in holidays, used offline and before the remote table has rows for that year. */
export function defaultHolidays(country: CountryCode, year: number): HolidayEntry[] {
  return RULES[country](year);
}

/** Checks if a date falls on a weekend (Saturday=6, Sunday=0). */
export function isWeekend(date: IsoDate): boolean {
  const dow = dayOfWeek(date);
  return dow === 0 || dow === 6;
}

/**
 * V3 (legacy): Resolves holidays where table completely replaces built-in rules for that year.
 * When the editable table has any row for that country and year it is the full truth for the year.
 * Deleted rows count as "the year is reviewed" but add no holiday.
 */
function resolveHolidaysV3(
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

/**
 * V3 (legacy): Lookup for display using V3 resolution.
 */
function holidayLookupV3(country: CountryCode, table: readonly HolidayRow[] = []): HolidayLookup {
  const cache = new Map<number, Map<IsoDate, string>>();
  return (date: IsoDate) => {
    const year = Number(date.slice(0, 4));
    let byDate = cache.get(year);
    if (!byDate) {
      byDate = new Map();
      for (const h of resolveHolidaysV3(country, year, table)) {
        const prev = byDate.get(h.date);
        byDate.set(h.date, prev ? `${prev} · ${h.name}` : h.name);
      }
      cache.set(year, byDate);
    }
    return byDate.get(date) ?? null;
  };
}

function completeValidatedCalendar(
  country: CountryCode,
  year: number,
  calendar?: ValidatedCalendar | null,
): ValidatedCalendar | null {
  return calendar?.isComplete &&
    calendar.deletedAt === null &&
    calendar.country === country &&
    calendar.year === year
    ? calendar
    : null;
}

/**
 * V5: Resolves holidays with transfer contract support.
 * Handles bilateral confirmation (tombstone + active with cross-referenced previousDate).
 * Returns entries plus metadata about uncertainty and tariff blocking.
 */
export function resolveHolidaysWithTransferContract(
  country: CountryCode,
  year: number,
  table: readonly HolidayRow[] = [],
  lastValidatedCalendar?: ValidatedCalendar | null,
): ResolveHolidaysResult {
  const prefix = `${year}-`;
  const rows = table.filter((r) => r.countryCode === country && r.date.startsWith(prefix));
  const validatedCalendar = completeValidatedCalendar(country, year, lastValidatedCalendar);

  // If no rows for this year and no validated calendar, use built-in rules
  if (rows.length === 0 && !validatedCalendar) {
    const entries = defaultHolidays(country, year);
    return {
      entries,
      uncertainDates: new Set<IsoDate>(),
      hasIncompleteTransferSignal: false,
      usedValidatedCalendar: false,
      blockedDates: new Set<IsoDate>(),
    };
  }

  // If validated calendar exists and is complete, use it atomically (ignores table signals)
  if (validatedCalendar) {
    const entries = validatedCalendar.entries;
    return {
      entries,
      uncertainDates: new Set<IsoDate>(),
      hasIncompleteTransferSignal: false,
      usedValidatedCalendar: true,
      validatedCalendarVersion: validatedCalendar.version,
      blockedDates: new Set<IsoDate>(),
    };
  }

  // Separate active and deleted rows
  const active = rows.filter((r) => !r.deletedAt);
  const deleted = rows.filter((r) => r.deletedAt);

  // Build maps for quick lookup
  const activeByDate = new Map<IsoDate, HolidayRow[]>();
  for (const a of active) {
    const arr = activeByDate.get(a.date) ?? [];
    arr.push(a);
    activeByDate.set(a.date, arr);
  }

  const deletedByDate = new Map<IsoDate, HolidayRow[]>();
  for (const d of deleted) {
    const arr = deletedByDate.get(d.date) ?? [];
    arr.push(d);
    deletedByDate.set(d.date, arr);
  }

  const uncertainDates = new Set<IsoDate>();
  const blockedDates = new Set<IsoDate>();
  const confirmedTransfers = new Map<IsoDate, IsoDate>(); // newDate -> oldDate
  let hasIncompleteTransferSignal = false;

  // Detect confirmed transfers (both tombstone and active with matching previousDate)
  for (const a of active) {
    if (a.previousDate) {
      const tombstones = deletedByDate.get(a.previousDate) ?? [];
      const matchingTombstone = tombstones.find((t) => t.previousDate === a.date);
      if (matchingTombstone) {
        // Confirmed bilateral transfer
        confirmedTransfers.set(a.date, a.previousDate);
      } else {
        // Incomplete transfer: active with previousDate but no matching tombstone
        hasIncompleteTransferSignal = true;
        uncertainDates.add(a.previousDate);
        blockedDates.add(a.previousDate);
      }
    }
  }

  // Check for tombstones with previousDate but no matching active (incomplete the other way)
  for (const d of deleted) {
    if (d.previousDate) {
      const matchingActive = active.find(
        (a) => a.date === d.previousDate && a.previousDate === d.date,
      );
      if (!matchingActive) {
        hasIncompleteTransferSignal = true;
        uncertainDates.add(d.previousDate);
        blockedDates.add(d.previousDate);
      }
    }
  }

  // Build final entries list: start with built-in defaults, then apply table changes
  const builtIn = defaultHolidays(country, year);
  const entriesMap = new Map<IsoDate, HolidayEntry[]>();
  for (const e of builtIn) {
    entriesMap.set(e.date, [e]);
  }

  // Apply deleted rows first (suppress defaults, but active rows will override)
  const deletedDates = new Set(deleted.map((d) => d.date));
  for (const date of deletedDates) {
    entriesMap.delete(date);
  }

  // Apply active rows: they replace the default of their date, and only different names of several
  // active rows are joined ("Navidad" in the table and built in is one holiday, not two).
  for (const [date, activeRows] of activeByDate) {
    const seen = new Set<string>();
    entriesMap.set(
      date,
      activeRows
        .filter((a) => !seen.has(a.name.trim()) && seen.add(a.name.trim()))
        .map((a) => ({ date, name: a.name, kind: a.kind })),
    );
  }

  // Apply confirmed transfers (suppress old date entirely, ensure new date with active entry)
  for (const [newDate, oldDate] of confirmedTransfers) {
    entriesMap.delete(oldDate);
    const activeEntries = activeByDate.get(newDate);
    const firstActive = activeEntries?.[0];
    if (firstActive) {
      // Use the first active entry for the new date (transfer destination)
      entriesMap.set(newDate, [
        { date: firstActive.date, name: firstActive.name, kind: firstActive.kind },
      ]);
    }
  }

  // Flatten entries: for each date, concatenate names if multiple, take first kind
  // UNLESS the date is uncertain (has incomplete transfer signal), then exclude it
  const entries: HolidayEntry[] = [];
  for (const [date, entryList] of entriesMap) {
    if (uncertainDates.has(date)) {
      // Uncertain dates are excluded from confirmed entries (lookup returns null)
      continue;
    }
    if (entryList.length > 0) {
      const firstEntry = entryList[0]!;
      entries.push({
        date,
        name: entryList.map((e) => e.name).join(' · '),
        kind: firstEntry.kind,
      });
    }
  }

  return {
    entries: entries.sort((x, y) => x.date.localeCompare(y.date)),
    uncertainDates,
    hasIncompleteTransferSignal,
    usedValidatedCalendar: false,
    blockedDates,
  };
}

/**
 * V5: Lookup for display (uses confirmed entries from V5 contract).
 * Returns null for uncertain/blocked dates (does not show confirmed holiday).
 */
export function holidayLookupContract(
  country: CountryCode,
  table: readonly HolidayRow[] = [],
  lastValidatedCalendar?: ValidatedCalendar | null,
): HolidayLookup {
  const cache = new Map<number, Map<IsoDate, string>>();
  return (date: IsoDate) => {
    const year = Number(date.slice(0, 4));
    let byDate = cache.get(year);
    if (!byDate) {
      byDate = new Map();
      const { entries } = resolveHolidaysWithTransferContract(
        country,
        year,
        table,
        lastValidatedCalendar,
      );
      for (const h of entries) {
        const prev = byDate.get(h.date);
        byDate.set(h.date, prev ? `${prev} · ${h.name}` : h.name);
      }
      cache.set(year, byDate);
    }
    return byDate.get(date) ?? null;
  };
}

/**
 * Incerteza de calendário. Até 2026-12-31 preserva a regra anterior (sinal de transferência
 * incompleta). A partir de 2027-01-01 (feriado manual) não há incerteza: sempre false.
 */
export function isDateUncertain(
  country: CountryCode,
  year: number,
  table: readonly HolidayRow[],
  date: IsoDate,
  lastValidatedCalendar?: ValidatedCalendar | null,
): boolean {
  if (isManualHolidayDate(date)) return false;
  const { uncertainDates } = resolveHolidaysWithTransferContract(
    country,
    year,
    table,
    lastValidatedCalendar,
  );
  return uncertainDates.has(date);
}

/**
 * Bloqueio de tarifa por incerteza. Até 2026-12-31 preserva a regra anterior (bloqueia data
 * incerta sem calendário validado). A partir de 2027-01-01 (feriado manual) nunca bloqueia.
 */
export function isTariffBlocked(
  country: CountryCode,
  year: number,
  table: readonly HolidayRow[],
  date: IsoDate,
  lastValidatedCalendar?: ValidatedCalendar | null,
): boolean {
  if (isManualHolidayDate(date)) return false;
  const validatedCalendar = completeValidatedCalendar(country, year, lastValidatedCalendar);
  if (validatedCalendar) return false;
  const { blockedDates } = resolveHolidaysWithTransferContract(
    country,
    year,
    table,
    validatedCalendar,
  );
  return blockedDates.has(date);
}

/**
 * R4 — tipo de dia para NOVOS cálculos de guardia, com corte em 2027-01-01 (decisão 16/12/2026):
 * - Até 2026-12-31: regra anterior (V5) — detecção automática pelo calendário, precedência
 *   feriado > finde > semana, e 'bloqueado' para data incerta sem calendário validado.
 * - A partir de 2027-01-01: manual — 'feriado' só com holidayOverride==='feriado'; caso contrário
 *   finde/semana. Nunca 'bloqueado'.
 * Guardias já salvas preservam o snapshot (store.ts), não usam este cálculo.
 */
export function calculateTipoDia(
  country: CountryCode,
  year: number,
  table: readonly HolidayRow[],
  date: IsoDate,
  lastValidatedCalendar?: ValidatedCalendar | null,
  holidayOverride?: HolidayOverride | null,
): TipoDiaOuBloqueado {
  if (isManualHolidayDate(date)) {
    if (holidayOverride === 'feriado') return 'feriado';
    return isWeekend(date) ? 'finde' : 'semana';
  }

  // Regra anterior (<= 2026-12-31).
  if (isTariffBlocked(country, year, table, date, lastValidatedCalendar)) {
    return 'bloqueado';
  }
  if (holidayOverride === 'feriado') return 'feriado';
  if (holidayOverride === 'no_feriado') {
    return isWeekend(date) ? 'finde' : 'semana';
  }
  const { entries } = resolveHolidaysWithTransferContract(
    country,
    year,
    table,
    lastValidatedCalendar,
  );
  if (entries.some((e) => e.date === date)) return 'feriado';
  if (isWeekend(date)) return 'finde';
  return 'semana';
}

/**
 * V5: Checks if a date has a confirmed holiday (for UI display).
 * Returns true only for confirmed holidays, false for uncertain/blocked dates.
 */
export function hasConfirmedHoliday(
  country: CountryCode,
  year: number,
  table: readonly HolidayRow[],
  date: IsoDate,
  lastValidatedCalendar?: ValidatedCalendar | null,
): boolean {
  const { entries } = resolveHolidaysWithTransferContract(
    country,
    year,
    table,
    lastValidatedCalendar,
  );
  return entries.some((e) => e.date === date);
}

/**
 * V3 (legacy): Holidays for a year. When the editable table has any row for that country and year it is
 * the full truth for the year (it can move or remove a holiday by decree); otherwise the
 * built-in rules apply. Deleted rows count as "the year is reviewed" but add no holiday.
 */
export function resolveHolidays(
  country: CountryCode,
  year: number,
  table: readonly HolidayRow[] = [],
): HolidayEntry[] {
  return resolveHolidaysV3(country, year, table);
}

/** V3 (legacy): Builds a cached lookup function over any years asked for. */
export function holidayLookup(
  country: CountryCode,
  table: readonly HolidayRow[] = [],
): HolidayLookup {
  return holidayLookupV3(country, table);
}
