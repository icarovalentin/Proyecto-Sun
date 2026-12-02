import {
  addDays,
  dayOfWeek,
  daysBetween,
  isGuardiaLocked,
  makeDate,
  pad2,
  periodOf,
  sumAmounts,
  type Amount,
  type Cobro,
  type Guardia,
  type HolidayLookup,
  type Institution,
  type IsoDate,
  type Period,
} from '@sun/core';

export interface CalendarCell {
  date: IsoDate;
  dayNumber: number;
  isOutsideMonth: boolean;
  isToday: boolean;
  holidayName: string | null;
  diurnas: Guardia[];
  nocturnas: Guardia[];
  topColor: string | null;
  bottomColor: string | null;
  topLabel: string | undefined;
  bottomLabel: string | undefined;
  locked: boolean;
}

export interface MonthSummary {
  count: number;
  hours: number;
  total: Amount;
}

export interface NextGuardiaInfo {
  guardia: Guardia;
  institution: Institution | null;
  kind: 'today' | 'tomorrow' | 'upcoming';
  daysUntil: number;
}

export function prevPeriod(period: Period): Period {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${pad2(m - 1)}`;
}

export function nextPeriod(period: Period): Period {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${pad2(m + 1)}`;
}

export function daysInMonth(period: Period): number {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function shortInstitutionLabel(name: string): string {
  const clean = name.trim();
  if (clean.length <= 10) return clean;
  const firstWord = clean.split(/\s+/)[0] ?? clean;
  if (firstWord.length >= 3 && firstWord.length <= 10) return firstWord;
  return `${clean.slice(0, 9)}…`;
}

/**
 * Builds a Monday-first calendar grid (35 or 42 cells) matching Main.dc.html & AEscritorio.dc.html.
 */
export function buildMonthGrid({
  period,
  guardias,
  institutionsById,
  cobros,
  today,
  holidays,
  filterInstitutionId,
}: {
  period: Period;
  guardias: readonly Guardia[];
  institutionsById: ReadonlyMap<string, Institution>;
  cobros: readonly Cobro[];
  today: IsoDate;
  holidays: HolidayLookup;
  filterInstitutionId: string | null;
}): CalendarCell[] {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  const firstOfMonth = makeDate(y, m, 1);
  // Monday-first offset: Monday(1)->0, Tuesday(2)->1, ..., Sunday(0)->6
  const leading = (dayOfWeek(firstOfMonth) + 6) % 7;
  const totalDays = daysInMonth(period);
  const trailing = (7 - ((leading + totalDays) % 7)) % 7;
  const totalCells = leading + totalDays + trailing;

  const byDate = new Map<IsoDate, Guardia[]>();
  for (const g of guardias) {
    if (g.deletedAt) continue;
    if (filterInstitutionId && g.institutionId !== filterInstitutionId) continue;
    const list = byDate.get(g.date);
    if (list) list.push(g);
    else byDate.set(g.date, [g]);
  }

  const startDate = addDays(firstOfMonth, -leading);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const date = addDays(startDate, i);
    const isOutsideMonth = periodOf(date) !== period;
    const dayNumber = Number(date.slice(8, 10));
    const list = byDate.get(date) ?? [];
    const diurnas = list.filter((g) => g.jornada === 'diurna');
    const nocturnas = list.filter((g) => g.jornada === 'nocturna');
    const firstD = diurnas[0];
    const firstN = nocturnas[0];
    const instD = firstD ? institutionsById.get(firstD.institutionId) : undefined;
    const instN = firstN ? institutionsById.get(firstN.institutionId) : undefined;

    cells.push({
      date,
      dayNumber,
      isOutsideMonth,
      isToday: !isOutsideMonth && date === today,
      holidayName: holidays(date),
      diurnas,
      nocturnas,
      topColor: instD?.color ?? null,
      bottomColor: instN?.color ?? null,
      topLabel: instD ? shortInstitutionLabel(instD.name) : undefined,
      bottomLabel: instN ? shortInstitutionLabel(instN.name) : undefined,
      locked: list.some((g) => isGuardiaLocked(g, cobros)),
    });
  }
  return cells;
}

export function monthSummary(
  period: Period,
  guardias: readonly Guardia[],
  filterInstitutionId: string | null,
): MonthSummary {
  const filtered = guardias.filter(
    (g) =>
      !g.deletedAt &&
      periodOf(g.date) === period &&
      (!filterInstitutionId || g.institutionId === filterInstitutionId),
  );
  return {
    count: filtered.length,
    hours: filtered.reduce((h, g) => h + g.hours, 0),
    total: sumAmounts(filtered.map((g) => g.amount)),
  };
}

export function findNextGuardia(
  guardias: readonly Guardia[],
  institutionsById: ReadonlyMap<string, Institution>,
  today: IsoDate,
): NextGuardiaInfo | null {
  const upcoming = [...guardias]
    .filter((g) => !g.deletedAt && g.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const next = upcoming[0];
  if (!next) return null;
  const daysUntil = daysBetween(today, next.date);
  const kind = daysUntil === 0 ? 'today' : daysUntil === 1 ? 'tomorrow' : 'upcoming';
  return {
    guardia: next,
    institution: institutionsById.get(next.institutionId) ?? null,
    kind,
    daysUntil,
  };
}

export function capitalize(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Formats short uppercase date for the Hero eyebrow without punctuation, e.g. "JUE 3 DIC". */
export function formatHeroDate(date: IsoDate, locale: string): string {
  const parts = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).formatToParts(new Date(`${date}T12:00:00Z`));
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  return [weekday, day, month]
    .map((v) => v.replace(/[.,]/g, '').trim())
    .filter(Boolean)
    .join(' ')
    .toUpperCase();
}
