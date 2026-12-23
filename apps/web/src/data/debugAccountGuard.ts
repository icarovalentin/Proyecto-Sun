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
  allowedExtraEmails?: readonly string[];
}

const EMAIL_PATTERN = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

function clean(value: string): string {
  return value.trim().toLowerCase();
}

export function createDebugAccountGuard(options: DebugAccountGuardOptions): DebugAccountGuard {
  // One explicit id+email pair per debug build; extra emails cover accounts created inside the app,
  // whose user id is only known after sign-up.
  const {
    enabled,
    allowedUserIds: ids = [],
    allowedEmails: emails = [],
    allowedExtraEmails: extraEmails = [],
  } = options;
  const id = ids[0]?.trim() ?? '';
  const email = clean(emails[0] ?? '');
  const extras = extraEmails.map(clean);
  const configured =
    ids.length === 1 &&
    emails.length === 1 &&
    /^[a-zA-Z0-9_-]+$/.test(id) &&
    EMAIL_PATTERN.test(email) &&
    extras.every((value) => EMAIL_PATTERN.test(value) && value !== email) &&
    new Set(extras).size === extras.length;
  const isAllowedExtraEmail = (value: string) => extras.includes(value);
  return {
    enabled,
    isAllowed(identity) {
      if (!enabled) return true;
      if (!configured || !identity || typeof identity.email !== 'string') return false;
      const identityEmail = clean(identity.email);
      if (identity.id === id && identityEmail === email) return true;
      return identity.id.trim() !== '' && isAllowedExtraEmail(identityEmail);
    },
    isAllowedEmail(value) {
      if (!enabled) return true;
      return configured && (clean(value) === email || isAllowedExtraEmail(clean(value)));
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
    allowedExtraEmails: enabled ? envList(import.meta.env.VITE_SUN_DEBUG_EXTRA_EMAILS) : [],
  });
}
