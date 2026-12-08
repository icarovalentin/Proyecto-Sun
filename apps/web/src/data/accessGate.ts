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

/**
 * Account is now required for all access. Guest mode removed.
 * New access without an authenticated account must go through onboarding + email auth.
 */
export function requiresAccountEntry(params: {
  user: AuthUser | null;
  authLoading: boolean;
  ready: boolean;
  state: AccessStateSlice;
}): boolean {
  return !params.user && !params.authLoading && params.ready;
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
