import {
  addDays,
  dayOfWeek,
  jornadaOf,
  makeDate,
  pad2,
  periodOf,
  type HHMM,
  type IsoDate,
  type Period,
} from '@sun/core';
import type { Translator } from '@sun/i18n';
import type {
  EquiposErrorCode,
  TeamClosing,
  TeamMember,
  TeamPlan,
  TeamPlanOffer,
  TeamShift,
  TeamSnapshot,
  TeamSwap,
} from './equiposClient';

export const ASUNCION_TZ = 'America/Asuncion';
export type InviteExpiryDays = 1 | 7 | 30;

export function equiposTabIndexForKey(
  event: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
  index: number,
  count: number,
): number | null {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  switch (event.key) {
    case 'ArrowLeft':
      return (index + count - 1) % count;
    case 'ArrowRight':
      return (index + 1) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

const MEMBER_COLORS = ['#0F9D8A', '#2F6FED', '#D6336C', '#FF7A1A', '#7C3AED', '#0E7490'] as const;

// Built once: every guardia of the month asks for its date and hours, and creating it is slow.
const ASUNCION_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: ASUNCION_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function asuncionParts(isoInstant: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const dt = new Date(isoInstant);
  const map = Object.fromEntries(ASUNCION_FORMAT.formatToParts(dt).map((p) => [p.type, p.value]));
  const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
  };
}

export function asuncionDateOf(isoInstant: string): IsoDate {
  const p = asuncionParts(isoInstant);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function asuncionPeriodOf(isoInstant: string): Period {
  return asuncionDateOf(isoInstant).slice(0, 7);
}

export function asuncionTimeOf(isoInstant: string): HHMM {
  const p = asuncionParts(isoInstant);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/**
 * Converts civil date + HH:MM in America/Asuncion into an RFC3339 UTC timestamp.
 * Resolves the active offset on that date via Intl rather than hardcoding -03/-04.
 */
export function asuncionToUtcIso(date: IsoDate, time: HHMM): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const guessUtc = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  const shown = asuncionParts(new Date(guessUtc).toISOString());
  const shownUtc = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute, 0, 0);
  const offsetMs = shownUtc - guessUtc;
  return new Date(guessUtc - offsetMs).toISOString();
}

export function shiftRangeIso(
  date: IsoDate,
  start: HHMM,
  end: HHMM,
): {
  startsAt: string;
  endsAt: string;
} {
  const endDate = end <= start ? addDays(date, 1) : date;
  return {
    startsAt: asuncionToUtcIso(date, start),
    endsAt: asuncionToUtcIso(endDate, end),
  };
}

export function memberColor(memberId: string, members: readonly TeamMember[]): string {
  const idx = members.findIndex((m) => m.id === memberId);
  return MEMBER_COLORS[(idx >= 0 ? idx : 0) % MEMBER_COLORS.length]!;
}

export function memberLabel(
  memberId: string,
  members: readonly TeamMember[],
  currentUserId: string | null,
  t: Translator,
): string {
  const idx = members.findIndex((m) => m.id === memberId);
  const member = idx >= 0 ? members[idx] : undefined;
  if (!member) return t.t('equipos.unknownMember');
  if (currentUserId && member.userId === currentUserId) return t.t('equipos.you');
  if (member.removedAt) return t.t('equipos.formerMember');
  if (member.userId === null) return t.t('equipos.deletedMember');
  const name = member.displayName?.trim();
  if (name) return name;
  return t.t('equipos.memberN', { n: idx + 1 });
}

export interface TeamCalendarCell {
  date: IsoDate;
  dayNumber: number;
  isOutsideMonth: boolean;
  isToday: boolean;
  diurnas: TeamShift[];
  nocturnas: TeamShift[];
  topColor: string | null;
  bottomColor: string | null;
  topLabel: string | undefined;
  bottomLabel: string | undefined;
  locked: boolean;
}

export function buildTeamMonthGrid({
  period,
  shifts,
  members,
  closings,
  today,
}: {
  period: Period;
  shifts: readonly TeamShift[];
  members: readonly TeamMember[];
  closings: readonly TeamClosing[];
  today: IsoDate;
}): TeamCalendarCell[] {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  const firstOfMonth = makeDate(y, m, 1);
  const leading = dayOfWeek(firstOfMonth);
  const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const trailing = (7 - ((leading + totalDays) % 7)) % 7;
  const totalCells = leading + totalDays + trailing;

  const closedSet = new Set(closings.map((c) => c.month));
  const byDate = new Map<IsoDate, TeamShift[]>();
  for (const s of shifts) {
    const d = asuncionDateOf(s.startsAt);
    const list = byDate.get(d);
    if (list) list.push(s);
    else byDate.set(d, [s]);
  }

  const startDate = addDays(firstOfMonth, -leading);
  const cells: TeamCalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const date = addDays(startDate, i);
    const cellPeriod = periodOf(date);
    const list = byDate.get(date) ?? [];
    const diurnas = list.filter((s) => jornadaOf(asuncionTimeOf(s.startsAt)) === 'diurna');
    const nocturnas = list.filter((s) => jornadaOf(asuncionTimeOf(s.startsAt)) === 'nocturna');
    const firstD = diurnas[0];
    const firstN = nocturnas[0];
    cells.push({
      date,
      dayNumber: Number(date.slice(8, 10)),
      isOutsideMonth: cellPeriod !== period,
      isToday: cellPeriod === period && date === today,
      diurnas,
      nocturnas,
      topColor: firstD ? memberColor(firstD.memberId, members) : null,
      bottomColor: firstN ? memberColor(firstN.memberId, members) : null,
      topLabel: diurnas.length > 1 ? String(diurnas.length) : undefined,
      bottomLabel: nocturnas.length > 1 ? String(nocturnas.length) : undefined,
      locked: closedSet.has(cellPeriod),
    });
  }
  return cells;
}

export function pendingSwapsForMonth(
  swaps: readonly TeamSwap[],
  shifts: readonly TeamShift[],
  month: Period,
): TeamSwap[] {
  const shiftMap = new Map(shifts.map((s) => [s.id, s]));
  return swaps.filter((sw) => {
    if (sw.status !== 'pending') return false;
    const sh = shiftMap.get(sw.shiftId);
    return sh ? asuncionPeriodOf(sh.startsAt) === month : false;
  });
}

export function shiftsForMonth(shifts: readonly TeamShift[], month: Period): TeamShift[] {
  return shifts.filter((s) => asuncionPeriodOf(s.startsAt) === month);
}

export function myMemberInSnapshot(
  snapshot: TeamSnapshot | null,
  currentUserId: string | null,
): TeamMember | null {
  if (!snapshot || !currentUserId) return null;
  return snapshot.members.find((m) => m.userId === currentUserId) ?? null;
}

/** The largest amount the server takes for one guardia. */
export const MAX_TEAM_AMOUNT = 1_000_000_000_000;

/** What the last guardia given to this person had: most services repeat function and amount. */
export function lastShiftOf(
  shifts: readonly TeamShift[],
  memberId?: string,
): TeamShift | undefined {
  return shifts
    .filter((s) => memberId === undefined || s.memberId === memberId)
    .reduce<TeamShift | undefined>(
      (last, s) => (last === undefined || s.startsAt > last.startsAt ? s : last),
      undefined,
    );
}

export function isTeamAmount(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && Number.isSafeInteger(value);
}

export function equiposErrorMessageKey(code: EquiposErrorCode): string {
  switch (code) {
    case 'UNAUTHENTICATED':
      return 'equipos.err.unauthenticated';
    case 'NOT_FOUND':
      return 'equipos.err.notFound';
    case 'FORBIDDEN':
      return 'equipos.err.forbidden';
    case 'INVALID_INPUT':
      return 'equipos.err.invalidInput';
    case 'INVALID_INVITE':
      return 'equipos.err.invalidInvite';
    case 'INVALID_STATE':
      return 'equipos.err.invalidState';
    case 'SHIFT_CONFLICT':
      return 'equipos.err.shiftConflict';
    case 'MONTH_CLOSED':
      return 'equipos.err.monthClosed';
    case 'PENDING_SWAPS':
      return 'equipos.err.pendingSwaps';
    case 'MEMBER_HAS_SHIFTS':
      return 'equipos.err.memberHasShifts';
    case 'ADMIN_MUST_TRANSFER':
      return 'equipos.err.adminMustTransfer';
    case 'PLAN_REQUIRED':
      return 'equipos.err.planRequired';
    case 'SEATS_FULL':
      return 'equipos.err.seatsFull';
    case 'TURN_FULL':
      return 'equipos.err.turnFull';
    case 'ROLE_EXISTS':
      return 'equipos.err.roleExists';
    case 'ROLE_MISMATCH':
      return 'equipos.err.roleMismatch';
    case 'IDEMPOTENCY_KEY_REUSED':
      return 'equipos.err.idempotency';
    case 'UNKNOWN_ACTION':
      return 'equipos.err.unknownAction';
    case 'OFFLINE':
      return 'equipos.err.offline';
    default:
      return 'equipos.err.unknown';
  }
}

export interface PlanQuote {
  base: number;
  /** People charged: everyone in a full period, only the new ones when adding to a running plan. */
  people: number;
  months: number;
  total: number;
}

const DAY_MS = 86_400_000;

/**
 * What the next payment costs. Same rule as `sun_team_plan_order`, which sets the real amount: with
 * more than 60 days left, adding people charges only the new ones for the months left.
 */
export function planQuote(
  offer: TeamPlanOffer,
  plan: TeamPlan | undefined,
  seats: number,
  nowMs: number,
): PlanQuote {
  const left = plan?.activeUntil ? Date.parse(plan.activeUntil) - nowMs : 0;
  const adding = left > 60 * DAY_MS && seats > (plan?.seats ?? 0);
  const base = adding ? 0 : offer.base;
  const people = adding ? seats - (plan?.seats ?? 0) : seats;
  const months = adding
    ? Math.ceil(left / DAY_MS / 30.4)
    : Math.max(1, Math.round(offer.days / 30.4));
  return { base, people, months, total: base + offer.perSeatMonth * months * people };
}
