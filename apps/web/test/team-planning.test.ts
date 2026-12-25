import { describe, expect, it } from 'vitest';
import { createTranslator } from '@sun/i18n';
import type { TeamProfession, TeamShift } from '../src/equipos/equiposClient';
import { monthCsv } from '../src/equipos/TeamBoard';
import { buildTeamReport } from '../src/pdf/reportModel';
import {
  coverageOf,
  freePlaces,
  fullTurnFor,
  monthReport,
  needFor,
  overfullDates,
  payFor,
  roleMarks,
  turnFill,
  turnsOfShift,
  type TeamRules,
} from '../src/equipos/teamPlanning';

const doctor: TeamProfession = {
  id: 'med',
  name: 'Médico/a',
  archived: false,
  // Two doctors on Thursdays, one the rest of the week.
  needDay: [1, 1, 1, 1, 2, 1, 1],
  needNight: [1, 1, 1, 1, 1, 1, 1],
  rateDay: [600_000, 800_000, 1_000_000],
  rateNight: [700_000, null, null],
};
const shift: TeamShift = {
  id: 's1',
  memberId: 'm1',
  role: 'Médico/a',
  roleId: 'med',
  startsAt: '2026-12-25T10:00:00Z',
  endsAt: '2026-12-25T22:00:00Z',
  amount: 1_200_000,
  bonus: 200_000,
};
const rules: TeamRules = {
  roles: [doctor],
  days: [
    {
      date: '2026-12-25',
      label: 'Navidad',
      bonus: 200_000,
      roles: [
        { roleId: 'med', needDay: 3, needNight: null, amountDay: null, amountNight: 1_500_000 },
      ],
    },
  ],
  shifts: [shift],
  holidays: (date) => (date === '2026-12-25' ? 'Navidad' : null),
};

describe('team planning', () => {
  it('asks for more people on Thursdays and whatever a special day says', () => {
    expect(needFor(doctor, rules.days, '2026-12-23', 'day')).toBe(1);
    expect(needFor(doctor, rules.days, '2026-12-24', 'day')).toBe(2);
    expect(needFor(doctor, rules.days, '2026-12-25', 'day')).toBe(3);
    expect(needFor(doctor, rules.days, '2026-12-25', 'night')).toBe(1);
  });

  it('counts the places still free', () => {
    expect(freePlaces(coverageOf(rules, '2026-12-25'))).toBe(3);
    expect(freePlaces(coverageOf(rules, '2026-12-25'), 'another')).toBe(0);
  });

  it('tells an empty turn, one with people missing and a complete one apart', () => {
    const at = (n: number) => Array.from({ length: n }, (_, i) => ({ ...shift, id: `s${i}` }));
    const day = (shifts: TeamShift[]) =>
      turnFill(coverageOf({ ...rules, shifts }, '2026-12-25')[0]!);
    expect(day([])).toMatchObject({ state: 'empty', ratio: 0 });
    expect(day(at(2))).toMatchObject({ state: 'partial', ratio: 2 / 3 });
    expect(day(at(3))).toMatchObject({ state: 'complete', extra: 0, over: 0 });
    expect(day(at(4))).toMatchObject({ state: 'complete', extra: 0, over: 1 });
    const withExtra = at(4).map((s, i) => ({ ...s, extra: i === 3 }));
    expect(day(withExtra)).toMatchObject({ state: 'complete', extra: 1, over: 0 });
    expect(overfullDates({ ...rules, shifts: withExtra }, '2026-12-25')).toEqual([]);
    // Somebody leaves: the extra covers the place.
    expect(day(withExtra.slice(1))).toMatchObject({ state: 'complete', extra: 0, over: 0 });
  });

  it('gives each profession its own short mark', () => {
    const named = (id: string, name: string) => ({ ...doctor, id, name });
    expect([
      ...roleMarks([named('a', 'Médico/a'), named('b', 'Matrona'), named('c', 'enfermero/a')]),
    ]).toEqual([
      ['a', 'Mé'],
      ['b', 'Ma'],
      ['c', 'E'],
    ]);
  });

  it('refuses one person more than the turn asks for', () => {
    // 26/12 is a Saturday: one doctor by day, one by night.
    const day = { ...shift, startsAt: '2026-12-26T10:00:00Z', endsAt: '2026-12-26T22:00:00Z' };
    const night = { ...day, startsAt: '2026-12-26T22:00:00Z', endsAt: '2026-12-27T10:00:00Z' };
    const taken = { ...rules, shifts: [day] };
    expect(fullTurnFor(taken, day)).toMatchObject({ turn: 'day', need: 1, filled: 1 });
    expect(fullTurnFor(taken, { ...day, roleId: null, role: ' médico/a' })).not.toBeNull();
    expect(fullTurnFor(taken, day, day)).toBeNull();
    expect(fullTurnFor(taken, night)).toBeNull();
    // A 24-hour guardia fills both turns; staying one hour longer does not.
    const whole = { ...day, endsAt: '2026-12-27T10:00:00Z' };
    expect(turnsOfShift(whole)).toHaveLength(2);
    expect(turnsOfShift({ ...day, endsAt: '2026-12-26T23:00:00Z' })).toHaveLength(1);
    expect(fullTurnFor({ ...rules, shifts: [whole] }, night)).toMatchObject({ turn: 'night' });
    // Two that were already there are pointed out and can still be edited.
    const over = { ...rules, shifts: [day, { ...day, id: 's2', memberId: 'm2' }] };
    expect(overfullDates(over, '2026-12-25')).toEqual(['2026-12-26']);
    expect(fullTurnFor(over, { ...day, endsAt: '2026-12-26T21:00:00Z' }, day)).toBeNull();
  });

  it('pays by type of day and turn, and adds the bonus of the day', () => {
    expect(payFor(rules, doctor, '2026-12-23', 'day')).toEqual({ amount: 600_000, bonus: 0 });
    expect(payFor(rules, doctor, '2026-12-26', 'day').amount).toBe(800_000);
    expect(payFor(rules, doctor, '2026-12-26', 'night').amount).toBe(700_000);
    expect(payFor(rules, doctor, '2026-12-25', 'day').amount).toBe(1_200_000);
    expect(payFor(rules, doctor, '2026-12-25', 'night').amount).toBe(1_700_000);
    expect(
      payFor(rules, { ...doctor, rateDay: null, rateNight: null }, '2026-12-23', 'day'),
    ).toEqual({ amount: null, bonus: 0 });
  });

  it('reports hours and values of the month, also as a sheet', () => {
    expect(monthReport(rules.shifts, '2026-12')).toMatchObject([
      { memberId: 'm1', hours: 12, total: 1_200_000, bonus: 200_000 },
    ]);
    const { content } = monthCsv(createTranslator('PY', 'es-PY'), '2026-12', rules.shifts, [
      { id: 'm1', userId: 'u1', role: 'member', createdAt: '', displayName: 'Ana Ruiz' },
    ]);
    const row = content.split('\r\n')[1]!.split(';');
    expect(row.slice(2)).toEqual([
      '07:00',
      '19:00',
      '12',
      'Ana Ruiz',
      'Médico/a',
      '1000000',
      '200000',
      '1200000',
    ]);
  });

  it('builds the PDF of the month with names, roles and private amounts left out', () => {
    const input = {
      t: createTranslator('PY', 'es-PY'),
      period: '2026-12' as const,
      team: { name: 'Clínica Ñandutí', color: '#0D9488' },
      shifts: rules.shifts,
      members: [
        { id: 'm1', userId: 'u1', role: 'member' as const, createdAt: '', displayName: 'Ana Ruiz' },
      ],
      roles: rules.roles,
    };
    expect(buildTeamReport(input)).toMatchObject({
      filename: 'sun-equipo-clinica-nanduti-2026-12.pdf',
      total: 1_200_000,
      groups: [{ name: 'Ana Ruiz', hours: 12, total: 1_200_000 }],
    });
    const hidden = rules.shifts.map((s) => ({ ...s, amount: null }));
    expect(buildTeamReport({ ...input, shifts: hidden }).total).toBeNull();
  });
});
