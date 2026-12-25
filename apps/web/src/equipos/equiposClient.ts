import { Capacitor } from '@capacitor/core';
import type { SupabaseClient } from '@supabase/supabase-js';

export type TeamRole = 'admin' | 'member';
export type SwapStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface TeamSummary {
  id: string;
  name: string;
  role: TeamRole;
}

export interface TeamDetail {
  id: string;
  name: string;
  createdAt: string;
}

export interface TeamMember {
  id: string;
  userId: string | null;
  role: TeamRole;
  createdAt: string;
  /** Profile name shared with the team; absent before the teams_completion_plan migration. */
  displayName?: string | null;
  /** Set when the member was removed or left; the row stays for shift and payment history. */
  removedAt?: string | null;
}

export interface TeamInvite {
  id: string;
  expiresAt: string;
  createdAt: string;
}

export interface TeamShift {
  id: string;
  memberId: string;
  role: string;
  startsAt: string;
  endsAt: string;
  /** Null for other members' shifts when viewed by a non-admin member. */
  amount: number | null;
}

export interface TeamSwap {
  id: string;
  shiftId: string;
  fromMemberId: string;
  targetMemberId: string;
  status: SwapStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export interface TeamClosing {
  id: string;
  month: string;
  createdAt: string;
}

export interface TeamPaymentOrder {
  id: string;
  closingId: string;
  memberId: string;
  amount: number;
  createdAt: string;
}

/** The signed-in person's own plan. Only whoever runs a team pays; members never do. */
export interface TeamPlan {
  active: boolean;
  activeUntil: string | null;
  seats: number;
  seatsUsed: number;
}

/** Current price, kept on the server: a base per period plus an amount per person per month. */
export interface TeamPlanOffer {
  currency: string;
  base: number;
  perSeatMonth: number;
  days: number;
  /** Bank details for a transfer; null while transfers are not offered. */
  transferInfo?: string | null;
}

export type PlanPaymentMethod = 'transfer';

/** A payment the person asked for and that is not confirmed yet. */
export interface TeamPlanOrder {
  code: string;
  amount: number;
  seats: number;
  method: string;
}

/** One of my guardias in any of my teams, for the personal calendar. */
export interface MyTeamShift {
  id: string;
  teamId: string;
  teamName: string;
  role: string;
  startsAt: string;
  endsAt: string;
  amount: number;
}

export interface TeamSnapshot {
  /** Absent before the teams_completion_plan migration. */
  plan?: TeamPlan;
  planOffer?: TeamPlanOffer | null;
  planOrder?: TeamPlanOrder | null;
  teamPlanActive?: boolean | null;
  teams: TeamSummary[];
  team: TeamDetail | null;
  members: TeamMember[];
  invites: TeamInvite[];
  shifts: TeamShift[];
  swaps: TeamSwap[];
  closings: TeamClosing[];
  paymentOrders: TeamPaymentOrder[];
}

export interface TeamActionPayloads {
  create_team: { requestId: string; name: string };
  create_invite: { requestId: string; teamId: string; expiresAt: string; token: string };
  revoke_invite: { requestId: string; teamId: string; inviteId: string };
  accept_invite: { requestId: string; token: string };
  transfer_admin: { requestId: string; teamId: string; memberId: string };
  assign_shift: {
    requestId: string;
    teamId: string;
    memberId: string;
    role: string;
    startsAt: string;
    endsAt: string;
    amount: number;
  };
  request_swap: { requestId: string; teamId: string; shiftId: string; targetMemberId: string };
  resolve_swap: { requestId: string; teamId: string; swapId: string; accept: boolean };
  close_month: { requestId: string; teamId: string; month: string };
  remove_member: { requestId: string; teamId: string; memberId: string };
  leave_team: { requestId: string; teamId: string };
  archive_team: { requestId: string; teamId: string };
  cancel_shift: { requestId: string; teamId: string; shiftId: string };
  /** Withdraws a swap nobody answered: whoever asked for it, or the admin. */
  cancel_swap: { requestId: string; teamId: string; swapId: string };
}

export interface TeamActionResults {
  create_team: { teamId: string; memberId: string };
  create_invite: { inviteId: string; expiresAt: string };
  revoke_invite: { inviteId: string; revoked: true };
  accept_invite: { teamId: string; memberId: string };
  transfer_admin: { teamId: string; memberId: string };
  assign_shift: { shiftId: string };
  request_swap: { swapId: string; status: 'pending' };
  resolve_swap: { swapId: string; status: 'accepted' | 'rejected' };
  close_month: { closingId: string; month: string };
  remove_member: { memberId: string; removed: true };
  leave_team: { teamId: string; left: true };
  archive_team: { teamId: string; archived: true };
  cancel_shift: { shiftId: string; cancelled: true };
  cancel_swap: { swapId: string; status: 'cancelled' };
}

/** Actions served by `sun_team_manage` (teams_completion_plan, security_review); the rest go to `sun_team_action`. */
export const MANAGE_ACTIONS: ReadonlySet<TeamActionName> = new Set<TeamActionName>([
  'remove_member',
  'leave_team',
  'archive_team',
  'cancel_shift',
  'cancel_swap',
]);

export type TeamActionName = keyof TeamActionPayloads;

export type EquiposErrorCode =
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'INVALID_INVITE'
  | 'INVALID_STATE'
  | 'SHIFT_CONFLICT'
  | 'MONTH_CLOSED'
  | 'PENDING_SWAPS'
  | 'MEMBER_HAS_SHIFTS'
  | 'ADMIN_MUST_TRANSFER'
  | 'PLAN_REQUIRED'
  | 'SEATS_FULL'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'UNKNOWN_ACTION'
  | 'OFFLINE'
  | 'UNKNOWN';

export class EquiposError extends Error {
  constructor(
    public readonly code: EquiposErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'EquiposError';
  }
}

export interface EquiposApi {
  snapshot(teamId?: string | null): Promise<TeamSnapshot>;
  action<A extends TeamActionName>(
    action: A,
    payload: TeamActionPayloads[A],
  ): Promise<TeamActionResults[A]>;
  /** Asks to pay the plan; the server sets the amount. */
  orderPlan?(seats: number, method: PlanPaymentMethod): Promise<TeamPlanOrder>;
}

const KNOWN_CODES: readonly EquiposErrorCode[] = [
  'UNKNOWN_ACTION',
  'IDEMPOTENCY_KEY_REUSED',
  'INVALID_INVITE',
  'INVALID_STATE',
  'INVALID_INPUT',
  'SHIFT_CONFLICT',
  'MONTH_CLOSED',
  'PENDING_SWAPS',
  'MEMBER_HAS_SHIFTS',
  'ADMIN_MUST_TRANSFER',
  'PLAN_REQUIRED',
  'SEATS_FULL',
  'UNAUTHENTICATED',
  'NOT_FOUND',
  'FORBIDDEN',
];

const SQL_ERRORS = new Map<string, EquiposErrorCode>([
  ['28000', 'UNAUTHENTICATED'],
  ['PGRST301', 'UNAUTHENTICATED'],
  ['P0002', 'NOT_FOUND'],
  ['42501', 'FORBIDDEN'],
  ['22023', 'INVALID_INPUT'],
  ['22P02', 'INVALID_INPUT'],
  ['22003', 'INVALID_INPUT'],
]);

const TOKEN_RE = /^[0-9a-f]{64}$/;
export const PUBLIC_WEB_ORIGIN = 'https://sunguardias.vercel.app';

export function isValidInviteToken(token: string): boolean {
  return TOKEN_RE.test(token);
}

/** Extracts a 64-hex token from either raw token text or an invite URL/hash. */
export function extractInviteToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (isValidInviteToken(trimmed)) return trimmed;
  const match = trimmed.match(/[?&]invite=([0-9a-f]{64})(?=&|$)/i);
  if (match && match[1]) return match[1].toLowerCase();
  return null;
}

/** Generates a 32-byte CSPRNG invite token encoded as 64 lowercase hex characters. */
export function generateInviteToken(): string {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (!c?.getRandomValues) {
    throw new Error('CSPRNG crypto.getRandomValues is unavailable');
  }
  const bytes = new Uint8Array(32);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newRequestId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (!c?.randomUUID) {
    throw new Error('crypto.randomUUID is unavailable');
  }
  return c.randomUUID();
}

/** Canonical share URL (`#/equipos?invite=<token>`), forcing public origin on Android Capacitor. */
export function buildInviteUrl(
  token: string,
  opts: { isNative?: boolean; origin?: string } = {},
): string {
  const native =
    opts.isNative ?? (Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform());
  const candidate =
    opts.origin ?? (typeof window !== 'undefined' ? window.location.origin : PUBLIC_WEB_ORIGIN);
  const base =
    native || !/^https?:\/\//i.test(candidate) ? PUBLIC_WEB_ORIGIN : candidate.replace(/\/+$/, '');
  return `${base}/#/equipos?invite=${token}`;
}

export function classifyEquiposError(err: unknown): EquiposError {
  if (err instanceof EquiposError) return err;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new EquiposError('OFFLINE', 'offline');
  }
  const error =
    typeof err === 'object' && err !== null
      ? (err as { message?: unknown; details?: unknown; code?: unknown })
      : { message: err };
  const msg = typeof error.message === 'string' ? error.message : '';
  const details = typeof error.details === 'string' ? error.details : '';
  for (const code of KNOWN_CODES) {
    if ([msg, details].some((value) => value.trim().toUpperCase() === code)) {
      return new EquiposError(code, code);
    }
  }
  const sqlError = typeof error.code === 'string' ? SQL_ERRORS.get(error.code) : undefined;
  if (sqlError) return new EquiposError(sqlError, sqlError);
  if (/failed to fetch|networkerror|network request failed|load failed|offline/i.test(msg)) {
    return new EquiposError('OFFLINE', 'offline');
  }
  return new EquiposError('UNKNOWN', 'unknown');
}

export function createSupabaseEquiposApi(client: SupabaseClient): EquiposApi {
  return {
    async snapshot(teamId = null) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new EquiposError('OFFLINE', 'offline');
      }
      const { data, error } = await client.rpc('sun_team_snapshot', {
        p_team_id: teamId,
      });
      if (error) throw classifyEquiposError(error);
      return data as TeamSnapshot;
    },
    async orderPlan(seats, method) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new EquiposError('OFFLINE', 'offline');
      }
      const { data, error } = await client.rpc('sun_team_plan_order', {
        p_seats: seats,
        p_method: method,
      });
      if (error) throw classifyEquiposError(error);
      return data as TeamPlanOrder;
    },
    async action(action, payload) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new EquiposError('OFFLINE', 'offline');
      }
      const rpc = MANAGE_ACTIONS.has(action) ? 'sun_team_manage' : 'sun_team_action';
      const { data, error } = await client.rpc(rpc, {
        p_action: action,
        p_payload: payload,
      });
      if (error) throw classifyEquiposError(error);
      return data as TeamActionResults[typeof action];
    },
  };
}
