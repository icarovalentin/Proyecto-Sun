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
  /** Only of a personal guardia. */
  institutionId?: string;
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
      institutionId: g.institutionId,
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

/**
 * What stops a personal guardia at `institutionId`: the same institution, and always a team. Another
 * institution at that time only warns, twice.
 */
export function blockingClashes(slots: readonly BusySlot[], institutionId: string): BusySlot[] {
  return slots.filter((s) => s.kind === 'team' || s.institutionId === institutionId);
}

/** Two guardias at the same time, for the notice that stays above the calendar. */
export interface OngoingClash {
  slots: [BusySlot, BusySlot];
  /** The stretch they share, as the person reads it. */
  date: IsoDate;
  start: string;
  end: string;
}

function civil(minutes: number): { date: IsoDate; time: string } {
  const iso = new Date(minutes * 60_000).toISOString();
  return { date: iso.slice(0, 10) as IsoDate, time: iso.slice(11, 16) };
}

/** Every pair at the same time whose day has not passed yet, the nearest first. */
export function ongoingClashes(slots: readonly BusySlot[], today: IsoDate): OngoingClash[] {
  return slots
    .flatMap((a, i) =>
      slots
        .slice(i + 1)
        .filter((b) => a.from < b.to && b.from < a.to && (a.date >= today || b.date >= today))
        .map((b) => (a.from <= b.from ? ([a, b] as const) : ([b, a] as const))),
    )
    .sort((x, y) => x[1].from - y[1].from)
    .map(([first, second]) => {
      const start = civil(second.from);
      return {
        slots: [first, second],
        date: start.date,
        start: start.time,
        end: civil(Math.min(first.to, second.to)).time,
      };
    });
}

export function slotPlace(t: Translator, slot: BusySlot): string {
  return slot.kind === 'team' ? t.t('clash.team', { name: slot.place }) : slot.place;
}

export function slotText(t: Translator, slot: BusySlot): string {
  return [slotPlace(t, slot), t.date(slot.date).replace(/[.,]/g, ''), `${slot.start} → ${slot.end}`]
    .filter(Boolean)
    .join(' · ');
}
