import { dayOfWeek, type HolidayLookup, type Guardia, type Institution } from '@sun/core';
import type { IsoDate, Period } from '@sun/core';
import type { Translator } from '@sun/i18n';
import {
  buildMonthGrid,
  calendarShiftColor,
  capitalize,
  nextPeriod,
  type CalendarInstitution,
} from '../calendar/calendarModel';
import { withTeamShifts, type CalendarTeamShift } from '../equipos/calendarTeamShifts';

/** One half of a day: the final colors of its first two institutions, as in the app. */
type HalfColors = string[];

export interface WidgetMonth {
  /** "2026-12": the widget picks its month by itself when the month changes. */
  id: Period;
  title: string;
  year: string;
  /** Empty cells before day 1 (the week starts on Sunday, as in the app). */
  lead: number;
  days: number;
  holidays: number[];
  /** Only the days with guardias. */
  marks: Record<string, { top: HalfColors; bottom: HalfColors }>;
}

/** EX-44: the calendar widget, already formatted in the app's language. */
export interface WidgetCalendar {
  timeZone: string;
  weekdays: string[];
  months: WidgetMonth[];
}

/** The widget stays right for months without the app opening. */
export const WIDGET_MONTHS = 6;

const colors = (groups: readonly CalendarInstitution[], shift: 'diurna' | 'nocturna') =>
  groups.slice(0, 2).map((group) => calendarShiftColor(group.color, shift));

export function buildWidgetCalendar(input: {
  guardias: readonly Guardia[];
  institutions: readonly Institution[];
  teamShifts: readonly CalendarTeamShift[];
  holidays: HolidayLookup;
  t: Translator;
  today: IsoDate;
  timeZone: string;
}): WidgetCalendar {
  const { t, today } = input;
  const institutionsById = new Map(input.institutions.map((i) => [i.id, i]));
  const months: WidgetMonth[] = [];
  let period = today.slice(0, 7) as Period;
  for (let i = 0; i < WIDGET_MONTHS; i++, period = nextPeriod(period)) {
    const cells = withTeamShifts(
      buildMonthGrid({
        period,
        guardias: input.guardias,
        institutionsById,
        cobros: [],
        today,
        holidays: input.holidays,
        filterInstitutionId: null,
      }),
      input.teamShifts,
    ).filter((cell) => !cell.isOutsideMonth);
    const marks: WidgetMonth['marks'] = {};
    for (const cell of cells) {
      const top = colors(cell.topInstitutions, 'diurna');
      const bottom = colors(cell.bottomInstitutions, 'nocturna');
      if (top.length + bottom.length > 0) marks[cell.dayNumber] = { top, bottom };
    }
    const first = cells[0]!.date;
    months.push({
      id: period,
      title: capitalize(t.date(first, { month: 'long' })),
      year: period.slice(0, 4),
      lead: dayOfWeek(first),
      days: cells.length,
      holidays: cells.filter((cell) => cell.holidayName).map((cell) => cell.dayNumber),
      marks,
    });
  }
  // 2026-02-01 is a Sunday.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    t
      .date(`2026-02-0${i + 1}`, { weekday: 'short' })
      .replace('.', '')
      .slice(0, 2)
      .toUpperCase(),
  );
  return { timeZone: input.timeZone, weekdays, months };
}
