import { isValidInviteToken } from './equiposClient';

const INVITE_KEY = 'sun:equipos:pending-invite';
const INVITE_TTL_MS = 30 * 60 * 1000;

export interface InviteIntent {
  token: string;
  userId: string | null;
  discardAfter: number;
}

interface PendingInvite extends InviteIntent {
  returnFromAuth: boolean;
}

function savePendingInvite(invite: PendingInvite): void {
  try {
    window.sessionStorage.setItem(INVITE_KEY, JSON.stringify(invite));
  } catch {
    // Keeping the invitation in React still supports login in the current document.
  }
}

export function readPendingInvite(): PendingInvite | null {
  try {
    const raw = window.sessionStorage.getItem(INVITE_KEY);
    if (raw === null) return null;
    const value: Partial<PendingInvite> | null = JSON.parse(raw);
    if (
      typeof value?.token === 'string' &&
      isValidInviteToken(value.token) &&
      typeof value.discardAfter === 'number' &&
      Number.isFinite(value.discardAfter) &&
      value.discardAfter > Date.now() &&
      typeof value.returnFromAuth === 'boolean' &&
      (value.userId === undefined || value.userId === null || typeof value.userId === 'string')
    ) {
      return {
        token: value.token,
        userId: value.userId ?? null,
        discardAfter: value.discardAfter,
        returnFromAuth: value.returnFromAuth,
      };
    }
  } catch {
    // Treat invalid or unavailable storage like an expired intent.
  }
  clearPendingInvite();
  return null;
}

export function clearPendingInvite(expectedToken?: string, expectedDiscardAfter?: number): void {
  if (expectedToken !== undefined) {
    const pending = readPendingInvite();
    if (
      pending?.token !== expectedToken ||
      (expectedDiscardAfter !== undefined && pending.discardAfter !== expectedDiscardAfter)
    )
      return;
  }
  try {
    window.sessionStorage.removeItem(INVITE_KEY);
  } catch {
    // The route still clears its in-memory intent.
  }
}

export function rememberIncomingInvite(token: string): InviteIntent {
  const intent = { token, userId: null, discardAfter: Date.now() + INVITE_TTL_MS };
  if (isValidInviteToken(token)) {
    savePendingInvite({ ...intent, returnFromAuth: false });
  } else {
    clearPendingInvite();
  }
  return intent;
}

export function bindPendingInviteUser(token: string, userId: string): void {
  const pending = readPendingInvite();
  if (pending?.token === token && pending.userId === null)
    savePendingInvite({ ...pending, userId });
}

export function markInviteAuthReturn(token: string): void {
  const pending = readPendingInvite();
  if (pending?.token === token) savePendingInvite({ ...pending, returnFromAuth: true });
}
