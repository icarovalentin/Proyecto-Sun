import { registerPlugin } from '@capacitor/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { isAndroidApp } from '../data/authCallback';

/**
 * EX-47: one institution is free; adding another asks for the personal plan, a monthly
 * subscription of Google Play. The server asks Google and keeps the answer; here there is only a
 * copy of it, so the app also knows it without connection. Institutions already saved are never
 * touched, whatever happens to the plan.
 */

/** Shown until Google Play says the real price of this person. */
export const PERSONAL_PLAN_PRICE = 10_000;
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.kodaapps.sun';

/** The answer of `sun_personal_plan` (supabase/migrations/20261229100000_personal_plan.sql). */
export interface PersonalPlan {
  userId: string;
  /** Whether this account is asked for the plan in the Android app, and on the web. */
  limitAndroid: boolean;
  limitWeb: boolean;
  active: boolean;
  state: string | null;
  expiresAt: string | null;
  autoRenewing: boolean;
  /** Google has to be asked again about some purchase. */
  check: boolean;
}

export type BillingErrorCode =
  'CANCELED' | 'OWNED' | 'OFFLINE' | 'NOT_FOUND' | 'BUSY' | 'OTHER_ACCOUNT' | 'UNAVAILABLE';

export interface PlayPurchase {
  token: string;
  pending: boolean;
  acknowledged: boolean;
}

/** SunBillingPlugin.java. */
export interface SunBillingApi {
  product(): Promise<{ price: string }>;
  subscribe(options: { account: string }): Promise<{ purchases: PlayPurchase[] }>;
  purchases(): Promise<{ purchases: PlayPurchase[] }>;
  manage(): Promise<void>;
}

let override: SunBillingApi | null | undefined;
let registered: SunBillingApi | undefined;
/** The purchase window of Google Play; null on the web. */
export function getBilling(): SunBillingApi | null {
  if (override !== undefined) return override;
  if (!isAndroidApp()) return null;
  return (registered ??= registerPlugin<SunBillingApi>('SunBilling'));
}
/** Test seam. */
export function setBilling(api: SunBillingApi | null | undefined): void {
  override = api;
}

const cacheKey = (userId: string) => `sun.personalPlan.${userId}`;
const known = new Map<string, PersonalPlan | null>();
const listeners = new Set<() => void>();

export function readPersonalPlan(userId: string): PersonalPlan | null {
  const memory = known.get(userId);
  if (memory !== undefined) return memory;
  let stored: PersonalPlan | null = null;
  try {
    stored = JSON.parse(localStorage.getItem(cacheKey(userId)) ?? 'null') as PersonalPlan | null;
  } catch {
    // Unreadable copy: the next refresh writes it again.
  }
  known.set(userId, stored);
  return stored;
}

export function savePersonalPlan(plan: PersonalPlan): void {
  known.set(plan.userId, plan);
  try {
    localStorage.setItem(cacheKey(plan.userId), JSON.stringify(plan));
  } catch {
    // Without storage it is asked again at the next opening.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePersonalPlan(userId: string | null | undefined): PersonalPlan | null {
  const read = () => (userId ? readPersonalPlan(userId) : null);
  return useSyncExternalStore(subscribe, read, read);
}

/** A renewal can take a while to be seen without connection; the server decides without it. */
const OFFLINE_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

export function isPlanActive(plan: PersonalPlan | null, now = Date.now()): boolean {
  return Boolean(
    plan?.active && plan.expiresAt && Date.parse(plan.expiresAt) + OFFLINE_GRACE_MS > now,
  );
}

/** Whether adding one more institution asks for the plan. Without an answer yet, nobody is stopped. */
export function needsPersonalPlan(
  plan: PersonalPlan | null,
  institutions: number,
  android = getBilling() !== null,
  now = Date.now(),
): boolean {
  if (!plan || institutions < 1) return false;
  return (android ? plan.limitAndroid : plan.limitWeb) && !isPlanActive(plan, now);
}

/** The value Google Play keeps with the purchase, so nobody else can use it (play.ts). */
export async function accountHashOf(userId: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(userId));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function billingErrorCode(error: unknown): BillingErrorCode {
  const code = (error as { code?: unknown } | null)?.code;
  return ['CANCELED', 'OWNED', 'OFFLINE', 'NOT_FOUND', 'BUSY', 'OTHER_ACCOUNT'].includes(
    String(code),
  )
    ? (code as BillingErrorCode)
    : 'UNAVAILABLE';
}

class PlanError extends Error {
  constructor(public readonly code: BillingErrorCode) {
    super(code);
  }
}

async function loadPlan(client: SupabaseClient): Promise<PersonalPlan> {
  const { data, error } = await client.rpc('sun_personal_plan');
  if (error || !data) throw new PlanError('OFFLINE');
  const plan = data as PersonalPlan;
  savePersonalPlan(plan);
  return plan;
}

async function askServer(client: SupabaseClient, body: Record<string, string>): Promise<void> {
  const { error } = await client.functions.invoke('play-billing', { body });
  if (!error) return;
  // supabase-js keeps the answer of the function in `context`.
  const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
  const answer = (await context?.json?.().catch(() => null)) as { error?: string } | null;
  throw new PlanError(
    answer?.error === 'OTHER_ACCOUNT' ? 'OTHER_ACCOUNT' : answer ? 'UNAVAILABLE' : 'OFFLINE',
  );
}

/**
 * Brings the plan up to date: the server's answer, Google's when it is due and, on Android, a
 * purchase of this phone that the server has not seen (Sun was closed in the middle, or a new phone).
 * `strict` makes a purchase that could not be confirmed an error; the silent refresh ignores it.
 */
export async function refreshPersonalPlan(
  client: SupabaseClient,
  {
    strict = false,
    billing = getBilling(),
  }: { strict?: boolean; billing?: SunBillingApi | null } = {},
): Promise<PersonalPlan> {
  let plan = await loadPlan(client);
  if (plan.check) {
    try {
      await askServer(client, { action: 'refresh' });
      plan = await loadPlan(client);
    } catch (error) {
      if (strict) throw error;
    }
  }
  if (!billing || plan.active || !(strict || plan.limitAndroid)) return plan;
  try {
    const { purchases } = await billing.purchases();
    for (const purchase of purchases) {
      if (!purchase.pending)
        await askServer(client, { action: 'verify', purchaseToken: purchase.token });
    }
    if (purchases.some((p) => !p.pending)) plan = await loadPlan(client);
  } catch (error) {
    if (strict) throw error;
  }
  return plan;
}

/** Opens Google's window and waits until the server confirmed the purchase. */
export async function buyPersonalPlan(
  client: SupabaseClient,
  userId: string,
  billing: SunBillingApi,
  onPaid?: () => void,
): Promise<'active' | 'pending'> {
  const { purchases } = await billing.subscribe({ account: await accountHashOf(userId) });
  const paid = purchases.filter((purchase) => !purchase.pending);
  if (paid.length === 0) return 'pending';
  onPaid?.();
  for (const purchase of paid)
    await askServer(client, { action: 'verify', purchaseToken: purchase.token });
  const plan = await loadPlan(client);
  if (!plan.active) throw new PlanError('UNAVAILABLE');
  return 'active';
}
