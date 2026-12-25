import { jornadaOf, type IsoDate } from '@sun/core';
import type { CalendarCell, CalendarInstitution } from '../calendar/calendarModel';
import { tinyName } from '../ui/names';
import type { MyTeamShift } from './equiposClient';
import { asuncionDateOf, asuncionTimeOf } from './equiposModel';

/** The team's sun, until its admin chooses another color. */
export const TEAM_SHIFT_COLOR = '#FF7A1A';

export function teamColor(color: string | null | undefined): string {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : TEAM_SHIFT_COLOR;
}

export interface CalendarTeamShift extends MyTeamShift {
  date: IsoDate;
  start: string;
  end: string;
  jornada: 'diurna' | 'nocturna';
}

export function calendarTeamShifts(shifts: readonly MyTeamShift[]): CalendarTeamShift[] {
  return shifts.map((s) => {
    const start = asuncionTimeOf(s.startsAt);
    return {
      ...s,
      date: asuncionDateOf(s.startsAt),
      start,
      end: asuncionTimeOf(s.endsAt),
      jornada: jornadaOf(start),
    };
  });
}

function groups(shifts: readonly CalendarTeamShift[]): CalendarInstitution[] {
  const byTeam = new Map<string, CalendarInstitution>();
  for (const s of shifts) {
    const group = byTeam.get(s.teamId);
    if (group) group.count++;
    else
      byTeam.set(s.teamId, {
        id: `team:${s.teamId}`,
        name: s.teamName,
        color: teamColor(s.teamColor),
        count: 1,
      });
  }
  return [...byTeam.values()];
}

/**
 * Paints my team guardias on the personal calendar. They only fill the day's bands: `diurnas` and
 * `nocturnas` stay as they are, so they are never moved, paid or added to Finanzas from here.
 */
export function withTeamShifts(
  cells: readonly CalendarCell[],
  shifts: readonly CalendarTeamShift[],
): CalendarCell[] {
  if (shifts.length === 0) return cells as CalendarCell[];
  return cells.map((cell) => {
    const own = shifts.filter((s) => s.date === cell.date);
    if (own.length === 0) return cell;
    const top = groups(own.filter((s) => s.jornada === 'diurna'));
    const bottom = groups(own.filter((s) => s.jornada === 'nocturna'));
    return {
      ...cell,
      topInstitutions: [...cell.topInstitutions, ...top],
      bottomInstitutions: [...cell.bottomInstitutions, ...bottom],
      topColor: cell.topColor ?? top[0]?.color ?? null,
      bottomColor: cell.bottomColor ?? bottom[0]?.color ?? null,
      topLabel: cell.topLabel ?? (top[0] && tinyName(top[0].name)),
      bottomLabel: cell.bottomLabel ?? (bottom[0] && tinyName(bottom[0].name)),
    };
  });
}
