// Team notices on the phone, through Firebase Cloud Messaging (HTTP v1).
// Plain TypeScript, no Deno, so vitest can read it.
import { noticeItems, type MailNotice } from './message.ts';

/** One person of one team, with the phones where their account is open. */
export interface PushBatch {
  owner: string;
  teamId: string;
  team: string;
  devices: string[];
  notices: MailNotice[];
}

export interface PushStore {
  claim(): Promise<PushBatch[]>;
  release(ids: string[]): Promise<void>;
  /** The app is no longer on that phone. */
  forget(device: string): Promise<void>;
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
/** Firebase takes 4096 bytes of data in all. */
const MAX_BODY = 900;

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

async function accessToken(account: ServiceAccount, send: Fetch): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: account.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })}`;
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[A-Z ]+-----|\s/g, '')), (c) =>
    c.charCodeAt(0),
  );
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign']);
  const signature = await crypto.subtle.sign(
    algorithm.name,
    key,
    new TextEncoder().encode(unsigned),
  );
  const response = await send(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${base64Url(new Uint8Array(signature))}`,
    }),
  });
  if (!response.ok) throw new Error(`Google token: HTTP ${response.status}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

/**
 * What the phone gets. Only data: SunPushService shows it, after checking that `owner` is the
 * account open there. Amounts stay in the app, as in the mail.
 */
export function buildPushData({ owner, teamId, team, notices }: PushBatch): Record<string, string> {
  const { items, heading } = noticeItems(notices);
  const only = notices.length === 1 ? notices[0]! : null;
  const body =
    items.length === 1
      ? [items[0]!.body, items[0]!.clash].filter(Boolean).join('\n')
      : items.map((i) => [i.title, i.body].filter(Boolean).join(': ')).join('\n');
  return {
    owner,
    id: notices[0]!.id,
    title: heading,
    body: body.length > MAX_BODY ? `${body.slice(0, MAX_BODY)}…` : body,
    team: team.slice(0, 120),
    // What a tap opens, in the shape of the app's own notices.
    target: JSON.stringify({
      teamId,
      kind: only?.kind ?? '',
      data: { date: only?.data.date, startsAt: only?.data.startsAt },
    }),
  };
}

/** Sends what is waiting and returns how many phones got something. */
export async function sendPushes(
  secret: string | undefined,
  store: PushStore,
  send: Fetch = fetch,
): Promise<number> {
  // Checked before claiming: without the key the notices have to stay unsent.
  if (!secret) return 0;
  const account = JSON.parse(secret) as ServiceAccount;
  const batches = await store.claim();
  if (batches.length === 0) return 0;

  let token: string;
  try {
    token = await accessToken(account, send);
  } catch (err) {
    await store.release(batches.flatMap((b) => b.notices.map((n) => n.id)));
    throw err;
  }

  let sent = 0;
  for (const batch of batches) {
    const data = buildPushData(batch);
    const results = await Promise.all(
      batch.devices.map(async (device): Promise<'sent' | 'later' | 'never'> => {
        try {
          const response = await send(
            `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
            {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              // After a day the notice is old news; it stays in the app.
              body: JSON.stringify({
                message: { fid: device, data, android: { priority: 'HIGH', ttl: '86400s' } },
              }),
            },
          );
          if (response.ok) return 'sent';
          const detail = await response.text();
          if (response.status === 404 && detail.includes('UNREGISTERED')) {
            await store.forget(device);
            return 'never';
          }
          console.error('push refused', response.status, detail.slice(0, 300));
          return response.status === 400 ? 'never' : 'later';
        } catch (err) {
          console.error('push failed', err instanceof Error ? err.message : err);
          return 'later';
        }
      }),
    );
    sent += results.filter((r) => r === 'sent').length;
    // Again next time only when no phone got it, so nobody is told twice.
    if (!results.includes('sent') && results.includes('later')) {
      await store.release(batch.notices.map((n) => n.id));
    }
  }
  return sent;
}
