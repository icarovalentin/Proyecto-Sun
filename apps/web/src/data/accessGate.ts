import type { AuthUser } from './auth';
import type { SunState } from './store';

export type AccessStateSlice = Pick<
  SunState,
  'prefs' | 'institutions' | 'guardias' | 'deletedGuardias' | 'cobros'
>;

/** True when a local guest store holds actual institutions, shifts, or payments. */
export function hasGuestRecords(
  state: Pick<SunState, 'institutions' | 'guardias' | 'deletedGuardias' | 'cobros'>,
): boolean {
  return (
    state.institutions.length > 0 ||
    state.guardias.length > 0 ||
    state.deletedGuardias.length > 0 ||
    state.cobros.length > 0
  );
}

/** True when the local guest workspace already existed (data or completed onboarding). */
export function hasExistingGuestData(state: AccessStateSlice): boolean {
  return state.prefs.onboardingDone || hasGuestRecords(state);
}

/**
 * New access without an authenticated account must go through onboarding + email auth.
 * Existing guests with prior local data keep non-destructive local access + migration offer.
 */
export function requiresAccountEntry(params: {
  user: AuthUser | null;
  authLoading: boolean;
  ready: boolean;
  state: AccessStateSlice;
}): boolean {
  return !params.user && !params.authLoading && params.ready && !hasExistingGuestData(params.state);
}

/** True when an existing unauthenticated guest has local data eligible for safe migration. */
export function hasMigratableGuestData(params: {
  user: AuthUser | null;
  authLoading: boolean;
  ready: boolean;
  state: AccessStateSlice;
}): boolean {
  return !params.user && !params.authLoading && params.ready && hasGuestRecords(params.state);
}
