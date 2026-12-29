import type { Translator } from '@sun/i18n';
import { SESSION_NOT_SAVED } from '../data/auth';

export type AuthAttempt = 'signIn' | 'signUp' | 'link' | 'google';

const FALLBACK: Record<AuthAttempt, string> = {
  signIn: 'cuenta.errorAuth',
  signUp: 'cuenta.errorSignUp',
  link: 'cuenta.linkSendError',
  google: 'cuenta.errorGoogle',
};

function isOffline(message: string): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return /failed to fetch|load failed|networkerror|network request|fetch failed|timed? ?out/i.test(
    message,
  );
}

/** The server refuses to sign in until the confirmation link is opened. */
export function isEmailNotConfirmed(message: string): boolean {
  return /email not confirmed/i.test(message);
}

/** What went wrong with the account, in words the person can act on. */
export function authFailureText(t: Translator, attempt: AuthAttempt, message = ''): string {
  if (message === SESSION_NOT_SAVED) return t.t('cuenta.sessionNotSaved');
  if (isOffline(message)) return t.t('cuenta.errorOffline');
  if (/rate limit|too many|security purposes/i.test(message)) return t.t('cuenta.errorTooMany');
  if (attempt === 'signUp') {
    if (/already (been )?registered|already exists/i.test(message))
      return t.t('cuenta.errorExists');
    if (/weak|easy to guess|pwned/i.test(message)) return t.t('cuenta.passwordWeak');
  }
  return t.t(FALLBACK[attempt]);
}

const WEBMAIL: readonly { domains: RegExp; name: string; url: string }[] = [
  { domains: /^(gmail|googlemail)\./, name: 'Gmail', url: 'https://mail.google.com/' },
  {
    domains: /^(outlook|hotmail|live|msn)\./,
    name: 'Outlook',
    url: 'https://outlook.live.com/mail/',
  },
  { domains: /^(yahoo|ymail)\./, name: 'Yahoo Mail', url: 'https://mail.yahoo.com/' },
  { domains: /^(icloud|me|mac)\.com$/, name: 'iCloud Mail', url: 'https://www.icloud.com/mail/' },
];

/** Where to read the mail of this address, when its provider is one of the well-known ones. */
export function webmailFor(email: string): { name: string; url: string } | null {
  const domain = email.trim().toLowerCase().split('@')[1] ?? '';
  return WEBMAIL.find((mail) => mail.domains.test(domain)) ?? null;
}
