import {
  durationMinutes,
  startMinute,
  type Guardia,
  type HHMM,
  type Institution,
  type IsoDate,
} from '@sun/core';
import type { Translator } from '@sun/i18n';
import { calendarTeamShifts } from './calendarTeamShifts';
import type { MyTeamShift } from './equiposClient';
import { asuncionDateOf, asuncionTimeOf } from './equiposModel';

/** A stretch of time already taken by one of my guardias, personal or from a team. */
export interface BusySlot {
  id: string;
  kind: 'personal' | 'team';
  place: string;
  date: IsoDate;
  start: string;
  end: string;
  /** Civil minutes, [from, to). */
  from: number;
  to: number;
}

export interface TimeRange {
  from: number;
  to: number;
}

export function rangeOfTimes(date: IsoDate, start: HHMM, end: HHMM): TimeRange {
  const from = startMinute(date, start);
  return { from, to: from + durationMinutes(start, end) };
}

/** From the server's instants, so a team guardia longer than a day keeps its real length. */
export function rangeOfShift(shift: { startsAt: string; endsAt: string }): TimeRange {
  const from = startMinute(asuncionDateOf(shift.startsAt), asuncionTimeOf(shift.startsAt) as HHMM);
  return { from, to: from + (Date.parse(shift.endsAt) - Date.parse(shift.startsAt)) / 60_000 };
}

export function personalSlots(
  guardias: readonly Guardia[],
  institutions: readonly Institution[],
): BusySlot[] {
  const names = new Map(institutions.map((i) => [i.id, i.name]));
  return guardias
    .filter((g) => !g.deletedAt)
    .map((g) => ({
      id: g.id,
      kind: 'personal',
      place: names.get(g.institutionId) ?? '',
      date: g.date,
      start: g.start,
      end: g.end,
      ...rangeOfTimes(g.date, g.start, g.end),
    }));
}

export function teamSlots(shifts: readonly MyTeamShift[]): BusySlot[] {
  return calendarTeamShifts(shifts).map((s) => ({
    id: s.id,
    kind: 'team',
    place: s.teamName,
    date: s.date,
    start: s.start,
    end: s.end,
    ...rangeOfShift(s),
  }));
}

/** What is already taken in that time. Touching ends do not clash: 24 h in a row is allowed. */
export function clashesWith(
  ranges: readonly TimeRange[],
  slots: readonly BusySlot[],
  exceptId?: string,
): BusySlot[] {
  return slots
    .filter((s) => s.id !== exceptId && ranges.some((r) => r.from < s.to && s.from < r.to))
    .sort((a, b) => a.from - b.from);
}

export function slotText(t: Translator, slot: BusySlot): string {
  const place = slot.kind === 'team' ? t.t('clash.team', { name: slot.place }) : slot.place;
  return [place, t.date(slot.date).replace(/[.,]/g, ''), `${slot.start} → ${slot.end}`]
    .filter(Boolean)
    .join(' · ');
}
