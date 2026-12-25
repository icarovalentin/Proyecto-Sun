import { describe, expect, it } from 'vitest';
import { createTranslator } from '@sun/i18n';
import type { TeamProfession, TeamShift } from '../src/equipos/equiposClient';
import { monthCsv } from '../src/equipos/TeamBoard';
import {
  coverageOf,
  freePlaces,
  monthReport,
  needFor,
  payFor,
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
});
