import {
  addDays,
  dayOfWeek,
  isWeekend,
  jornadaOf,
  type HHMM,
  type IsoDate,
  type Period,
} from '@sun/core';
import { asuncionDateOf, asuncionPeriodOf, asuncionTimeOf } from './equiposModel';
import type {
  TeamApplication,
  TeamDay,
  TeamProfession,
  TeamRates,
  TeamShift,
  TeamTurn,
} from './equiposClient';

export const TURNS: readonly TeamTurn[] = ['day', 'night'];
export const TURN_HOURS: Record<TeamTurn, { start: HHMM; end: HHMM }> = {
  day: { start: '07:00', end: '19:00' },
  night: { start: '19:00', end: '07:00' },
};
export const MAX_NEED = 20;

/** Everything needed to know how many people a turn asks for and what it pays. */
export interface TeamRules {
  roles: readonly TeamProfession[];
  days: readonly TeamDay[];
  shifts: readonly TeamShift[];
  /** Name of the holiday on that date, or null. */
  holidays: (date: IsoDate) => string | null;
}

export function turnOfShift(shift: Pick<TeamShift, 'startsAt'>): TeamTurn {
  return jornadaOf(asuncionTimeOf(shift.startsAt)) === 'diurna' ? 'day' : 'night';
}

export interface TurnRef {
  date: IsoDate;
  turn: TeamTurn;
}

/**
 * Turns a guardia fills, same rule as turns_of() in the database: the one it starts in and every
 * later one it covers at least half of. A 24-hour guardia fills the day and the night.
 */
export function turnsOfShift(shift: Pick<TeamShift, 'startsAt' | 'endsAt'>): TurnRef[] {
  const date = asuncionDateOf(shift.startsAt);
  const [hour, minute] = asuncionTimeOf(shift.startsAt).split(':').map(Number);
  const startHour = hour! + minute! / 60;
  const endHour = startHour + shiftHours(shift);
  const turns: TurnRef[] = [{ date, turn: turnOfShift(shift) }];
  for (let from = startHour < 7 ? 7 : startHour < 19 ? 19 : 31; from + 6 <= endHour; from += 12) {
    turns.push({
      date: addDays(date, Math.floor(from / 24)),
      turn: from % 24 === 7 ? 'day' : 'night',
    });
  }
  return turns;
}

export function activeRoles(roles: readonly TeamProfession[]): TeamProfession[] {
  return roles.filter((r) => !r.archived);
}

/** The profession a guardia fills; the ones from the older app only carry its name. */
export function roleOfShift(
  shift: Pick<TeamShift, 'roleId' | 'role'>,
  roles: readonly TeamProfession[],
): TeamProfession | undefined {
  if (shift.roleId) return roles.find((r) => r.id === shift.roleId);
  const name = shift.role.trim().toLowerCase();
  return roles.find((r) => !r.archived && r.name.trim().toLowerCase() === name);
}

/** People a turn asks for: what that date says, or else its day of the week. */
export function needFor(
  role: TeamProfession,
  days: readonly TeamDay[],
  date: IsoDate,
  turn: TeamTurn,
): number {
  const own = days.find((d) => d.date === date)?.roles.find((r) => r.roleId === role.id);
  const special = turn === 'day' ? own?.needDay : own?.needNight;
  return special ?? (turn === 'day' ? role.needDay : role.needNight)[dayOfWeek(date)] ?? 0;
}

/** Same rule as the personal rates: empty takes the weekday of that turn, then the weekday by day. */
export function rateFor(
  rateDay: TeamRates,
  rateNight: TeamRates,
  turn: TeamTurn,
  kind: 0 | 1 | 2,
): number | null {
  const own = turn === 'day' ? rateDay : rateNight;
  return own[kind] ?? own[0] ?? rateDay[0];
}

export interface TurnPay {
  /** Bonus included. Null when nobody set a value, or when it is not mine to see. */
  amount: number | null;
  bonus: number;
}

export function payFor(
  rules: Pick<TeamRules, 'days' | 'holidays'>,
  role: TeamProfession,
  date: IsoDate,
  turn: TeamTurn,
): TurnPay {
  const day = rules.days.find((d) => d.date === date);
  const own = day?.roles.find((r) => r.roleId === role.id);
  const bonus = day?.bonus ?? 0;
  const kind = rules.holidays(date) !== null ? 2 : isWeekend(date) ? 1 : 0;
  const base =
    (turn === 'day' ? own?.amountDay : own?.amountNight) ??
    (role.rateDay && role.rateNight ? rateFor(role.rateDay, role.rateNight, turn, kind) : null);
  return { amount: base === null ? null : base + bonus, bonus };
}

export interface RoleCoverage {
  role: TeamProfession;
  need: number;
  shifts: TeamShift[];
  /** Places still free; never negative. */
  free: number;
  /** People the admin added on purpose to a complete turn. */
  extra: number;
  /** The rest above the limit: guardias from before it, or places taken away later. */
  over: number;
}

export interface TurnCoverage {
  turn: TeamTurn;
  roles: RoleCoverage[];
  /** Guardias with a function that is not one of the team's professions. */
  others: TeamShift[];
  free: number;
}

export function coverageOf(
  rules: Pick<TeamRules, 'roles' | 'days' | 'shifts'>,
  date: IsoDate,
): TurnCoverage[] {
  const own = rules.shifts.flatMap((shift) =>
    turnsOfShift(shift)
      .filter((o) => o.date === date)
      .map(({ turn }) => ({ shift, turn })),
  );
  return TURNS.map((turn) => {
    const inTurn = own.filter((o) => o.turn === turn).map((o) => o.shift);
    const roles = activeRoles(rules.roles)
      .map((role): RoleCoverage => {
        const shifts = inTurn.filter((s) => roleOfShift(s, rules.roles)?.id === role.id);
        const need = needFor(role, rules.days, date, turn);
        const extra = Math.min(
          Math.max(0, shifts.length - need),
          shifts.filter((s) => s.extra).length,
        );
        return {
          role,
          need,
          shifts,
          free: Math.max(0, need - shifts.length),
          extra,
          over: Math.max(0, shifts.length - need - extra),
        };
      })
      .filter((c) => c.need > 0 || c.shifts.length > 0);
    const placed = new Set(roles.flatMap((c) => c.shifts.map((s) => s.id)));
    return {
      turn,
      roles,
      others: inTurn.filter((s) => !placed.has(s.id)),
      free: roles.reduce((sum, c) => sum + c.free, 0),
    };
  });
}

export function freePlaces(coverage: readonly TurnCoverage[], roleId?: string | null): number {
  return coverage
    .flatMap((c) => c.roles)
    .filter((c) => !roleId || c.role.id === roleId)
    .reduce((sum, c) => sum + c.free, 0);
}

/**
 * The first turn that already has everybody it asks for, or null when the guardia fits. The server
 * refuses the same ones: it only looks at the turns the guardia did not fill before the change.
 */
export function fullTurnFor(
  rules: Pick<TeamRules, 'roles' | 'days' | 'shifts'>,
  next: Pick<TeamShift, 'roleId' | 'role' | 'startsAt' | 'endsAt'>,
  editing?: TeamShift,
): (TurnRef & { role: TeamProfession; need: number; filled: number }) | null {
  const role = roleOfShift(next, rules.roles);
  if (!role) return null;
  // An extra has no place of its own: it is asked again whether there is one now.
  const before =
    editing && !editing.extra && roleOfShift(editing, rules.roles)?.id === role.id
      ? turnsOfShift(editing)
      : [];
  for (const { date, turn } of turnsOfShift(next)) {
    if (before.some((b) => b.date === date && b.turn === turn)) continue;
    const need = needFor(role, rules.days, date, turn);
    const filled = rules.shifts.filter(
      (s) =>
        s.id !== editing?.id &&
        roleOfShift(s, rules.roles)?.id === role.id &&
        turnsOfShift(s).some((o) => o.date === date && o.turn === turn),
    ).length;
    if (filled >= need) return { date, turn, role, need, filled };
  }
  return null;
}

/**
 * How a turn stands, for the calendar: `none` asks for nobody, `people` has guardias but no
 * professions to compare them with.
 */
export interface TurnFill {
  state: 'none' | 'empty' | 'partial' | 'complete' | 'people';
  /** Part of the places that are filled, from 0 to 1. */
  ratio: number;
  people: number;
  extra: number;
  over: number;
}

export function turnFill({ roles, others, free }: TurnCoverage): TurnFill {
  const sum = (of: (r: RoleCoverage) => number) => roles.reduce((n, r) => n + of(r), 0);
  const need = sum((r) => r.need);
  const people = sum((r) => r.shifts.length) + others.length;
  const filled = need - free;
  const state =
    need === 0
      ? people > 0
        ? 'people'
        : 'none'
      : free === 0
        ? 'complete'
        : filled > 0
          ? 'partial'
          : 'empty';
  return {
    state,
    ratio: need > 0 ? filled / need : 0,
    people,
    extra: sum((r) => r.extra),
    over: sum((r) => r.over),
  };
}

/** The shortest mark that tells each profession apart: M, E, or Me and Ma when they start alike. */
export function roleMarks(roles: readonly TeamProfession[]): Map<string, string> {
  const names = activeRoles(roles).map((r) => ({ id: r.id, name: r.name.trim() }));
  return new Map(
    names.map(({ id, name }) => {
      const alike = (length: number) =>
        names.some(
          (o) =>
            o.id !== id &&
            o.name.slice(0, length).toLowerCase() === name.slice(0, length).toLowerCase(),
        );
      const mark = name.slice(0, alike(1) ? (alike(2) ? 3 : 2) : 1);
      return [id, mark.charAt(0).toUpperCase() + mark.slice(1).toLowerCase()];
    }),
  );
}

/** Days from `today` on with more people than places, for the admin to sort out. */
export function overfullDates(
  rules: Pick<TeamRules, 'roles' | 'days' | 'shifts'>,
  today: IsoDate,
): IsoDate[] {
  const dates = new Set(rules.shifts.flatMap((s) => turnsOfShift(s).map((o) => o.date)));
  return [...dates]
    .filter((d) => d >= today && coverageOf(rules, d).some((c) => c.roles.some((r) => r.over > 0)))
    .sort();
}

export function pendingApplications(
  applications: readonly TeamApplication[],
  filter: Partial<Pick<TeamApplication, 'date' | 'turn' | 'roleId' | 'memberId'>> = {},
): TeamApplication[] {
  return applications.filter(
    (a) =>
      a.status === 'pending' &&
      Object.entries(filter).every(([key, value]) => a[key as keyof TeamApplication] === value),
  );
}

export interface PersonMonth {
  memberId: string;
  shifts: TeamShift[];
  hours: number;
  /** Null when some amount is private. */
  total: number | null;
  bonus: number;
}

export function shiftHours(shift: Pick<TeamShift, 'startsAt' | 'endsAt'>): number {
  return (Date.parse(shift.endsAt) - Date.parse(shift.startsAt)) / 3_600_000;
}

/** Who worked in the month, each with their guardias in order. The one with most hours goes first. */
export function monthReport(shifts: readonly TeamShift[], month: Period): PersonMonth[] {
  const people = new Map<string, PersonMonth>();
  const own = shifts
    .filter((s) => asuncionPeriodOf(s.startsAt) === month)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (const s of own) {
    const person = people.get(s.memberId) ?? {
      memberId: s.memberId,
      shifts: [],
      hours: 0,
      total: 0,
      bonus: 0,
    };
    person.shifts.push(s);
    person.hours += shiftHours(s);
    person.total = person.total === null || s.amount === null ? null : person.total + s.amount;
    person.bonus += s.bonus ?? 0;
    people.set(s.memberId, person);
  }
  return [...people.values()].sort((a, b) => b.hours - a.hours);
}

/** Changes one weekday, or all of them when `day` is null. */
export function withNeed(need: readonly number[], day: number | null, value: number): number[] {
  const next = Math.min(MAX_NEED, Math.max(0, value));
  return need.map((n, i) => (day === null || day === i ? next : n));
}

/** The number most weekdays share: what the profession asks for "by default". */
export function usualNeed(need: readonly number[]): number {
  const count = (n: number) => need.filter((x) => x === n).length;
  return need.reduce((best, n) => (count(n) > count(best) ? n : best), need[0] ?? 0);
}
