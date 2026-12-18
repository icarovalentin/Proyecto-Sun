export interface DebugAccountIdentity {
  id: string;
  email?: string | null;
}

export interface DebugAccountGuard {
  readonly enabled: boolean;
  isAllowed(identity: DebugAccountIdentity | null): boolean;
  isAllowedEmail(email: string): boolean;
}

export interface DebugAccountGuardOptions {
  enabled: boolean;
  allowedUserIds?: readonly string[];
  allowedEmails?: readonly string[];
}

function clean(value: string): string {
  return value.trim().toLowerCase();
}

export function createDebugAccountGuard(options: DebugAccountGuardOptions): DebugAccountGuard {
  // One explicit pair per debug build. Independent lists permit cross-account matches.
  const { enabled, allowedUserIds: ids = [], allowedEmails: emails = [] } = options;
  const id = ids[0]?.trim() ?? '';
  const email = clean(emails[0] ?? '');
  const configured =
    ids.length === 1 &&
    emails.length === 1 &&
    /^[a-zA-Z0-9_-]+$/.test(id) &&
    /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email);
  return {
    enabled,
    isAllowed(identity) {
      return (
        !enabled ||
        (configured &&
          identity?.id === id &&
          typeof identity.email === 'string' &&
          clean(identity.email) === email)
      );
    },
    isAllowedEmail(value) {
      return !enabled || (configured && clean(value) === email);
    },
  };
}

function envList(value: unknown): string[] {
  return typeof value === 'string' ? value.split(',') : [];
}

export function createEnvironmentDebugAccountGuard(): DebugAccountGuard {
  const dedicatedBuild = import.meta.env.MODE === 'sun-debug';
  const enabled =
    dedicatedBuild || (import.meta.env.DEV && import.meta.env.VITE_SUN_DEBUG_ACCOUNT_GUARD === '1');
  return createDebugAccountGuard({
    enabled,
    allowedUserIds: enabled ? envList(import.meta.env.VITE_SUN_DEBUG_ALLOWED_USER_IDS) : [],
    allowedEmails: enabled ? envList(import.meta.env.VITE_SUN_DEBUG_ALLOWED_EMAILS) : [],
  });
}
