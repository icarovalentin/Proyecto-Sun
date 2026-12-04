import { tinyName } from '../ui/names';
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

export interface CalendarInstitution {
  id: string;
  name: string;
  color: string | null;
  count: number;
}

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
  topInstitutions: readonly CalendarInstitution[];
  bottomInstitutions: readonly CalendarInstitution[];
  locked: boolean;
}

function institutionsForShifts(
  shifts: readonly Guardia[],
  institutionsById: ReadonlyMap<string, Institution>,
): CalendarInstitution[] {
  const groups = new Map<string, CalendarInstitution>();
  for (const shift of shifts) {
    const group = groups.get(shift.institutionId);
    if (group) {
      group.count++;
    } else {
      const institution = institutionsById.get(shift.institutionId);
      groups.set(shift.institutionId, {
        id: shift.institutionId,
        name: institution?.name ?? shift.institutionId,
        color: institution?.color ?? null,
        count: 1,
      });
    }
  }
  return [...groups.values()];
}

/** The first two institution colors stay visible; additional institutions are counted separately. */
export function calendarBandBackground(
  groups: readonly CalendarInstitution[],
  shift: 'diurna' | 'nocturna' = 'diurna',
): string {
  const canMix =
    shift === 'nocturna' &&
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('color', 'color-mix(in srgb, red 55%, white)');
  const colors = groups.slice(0, 2).map((group) => {
    const color = group.color ?? 'var(--line)';
    return canMix ? `color-mix(in srgb, ${color} 55%, var(--cell))` : color;
  });
  if (colors.length === 0) return 'transparent';
  if (shift === 'nocturna' && !canMix) {
    const rgba = colors.map((color) => {
      const match = /^#([0-9a-f]{6})$/i.exec(color);
      if (!match) return null;
      const value = Number.parseInt(match[1]!, 16);
      return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, 0.55)`;
    });
    if (rgba.every(Boolean)) {
      const stops =
        rgba.length === 1
          ? `${rgba[0]}, ${rgba[0]}`
          : `${rgba[0]} 0%, ${rgba[0]} 50%, ${rgba[1]} 50%, ${rgba[1]} 100%`;
      return `linear-gradient(90deg, ${stops}), var(--cell)`;
    }
  }
  if (colors.length === 1) return colors[0]!;
  return `linear-gradient(90deg, ${colors[0]} 0%, ${colors[0]} 50%, ${colors[1]} 50%, ${colors[1]} 100%)`;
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

export function defaultDateForPeriod(period: Period, today: IsoDate): IsoDate {
  return period === periodOf(today) ? today : `${period}-01`;
}

export function calendarWeeks<Cell>(cells: readonly Cell[]): Cell[][] {
  const weeks: Cell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function calendarArrowDate(date: IsoDate, key: string): IsoDate | null {
  switch (key) {
    case 'ArrowLeft':
      return addDays(date, -1);
    case 'ArrowRight':
      return addDays(date, 1);
    case 'ArrowUp':
      return addDays(date, -7);
    case 'ArrowDown':
      return addDays(date, 7);
    case 'Home':
      return addDays(date, -dayOfWeek(date));
    case 'End':
      return addDays(date, 6 - dayOfWeek(date));
    default:
      return null;
  }
}

export function daysInMonth(period: Period): number {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Builds a Sunday-first calendar grid with complete weeks.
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
  const leading = dayOfWeek(firstOfMonth);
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
      topLabel: instD ? tinyName(instD.name) : undefined,
      bottomLabel: instN ? tinyName(instN.name) : undefined,
      topInstitutions: institutionsForShifts(diurnas, institutionsById),
      bottomInstitutions: institutionsForShifts(nocturnas, institutionsById),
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
