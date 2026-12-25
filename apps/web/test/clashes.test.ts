import { describe, expect, it } from 'vitest';
import type { Guardia, Institution } from '@sun/core';
import { calendarTeamShifts, teamColor, withTeamShifts } from '../src/equipos/calendarTeamShifts';
import {
  clashesWith,
  personalSlots,
  rangeOfShift,
  rangeOfTimes,
  teamSlots,
} from '../src/equipos/clashes';
import type { CalendarCell } from '../src/calendar/calendarModel';

const guardia = (id: string, date: string, start: string, end: string, deletedAt: string | null) =>
  ({ id, institutionId: 'i1', date, start, end, deletedAt }) as Guardia;
const shift = {
  id: 's1',
  teamId: 't1',
  teamName: 'Urgencias',
  teamColor: '#D6336C',
  role: 'Médico/a',
  // 25/12, 07:00 a 19:00 in Asunción.
  startsAt: '2026-12-25T10:00:00Z',
  endsAt: '2026-12-25T22:00:00Z',
  amount: 1,
};

describe('clashes between personal and team guardias', () => {
  it('finds the overlap across midnight and lets touching ends pass', () => {
    const slots = personalSlots(
      [
        guardia('overnight', '2026-12-24', '20:00', '08:00', null),
        guardia('after', '2026-12-25', '19:00', '07:00', null),
        guardia('deleted', '2026-12-25', '07:00', '19:00', '2026-12-01T00:00:00Z'),
      ],
      [{ id: 'i1', name: 'IPS Ingavi' } as Institution],
    );
    expect(clashesWith([rangeOfShift(shift)], slots)).toMatchObject([
      { id: 'overnight', kind: 'personal', place: 'IPS Ingavi' },
    ]);
  });

  it('counts the guardias of other teams and skips the one being edited', () => {
    const day = [rangeOfTimes('2026-12-25', '12:00', '13:00')];
    expect(clashesWith(day, teamSlots([shift]))).toMatchObject([
      { kind: 'team', place: 'Urgencias', start: '07:00', end: '19:00' },
    ]);
    expect(clashesWith(day, teamSlots([shift]), 's1')).toEqual([]);
  });

  it('paints the calendar with the color of the team', () => {
    const cell = {
      date: '2026-12-25',
      topInstitutions: [],
      bottomInstitutions: [],
    } as unknown as CalendarCell;
    expect(withTeamShifts([cell], calendarTeamShifts([shift]))[0]!.topColor).toBe('#D6336C');
    expect(teamColor(null)).toBe('#FF7A1A');
  });
});
