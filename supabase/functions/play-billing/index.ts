// Asks Google Play about a subscription and stores the answer. The app only sends the purchase
// token; whether it is paid, until when, and whose it is comes from Google.
//   { action: 'verify', purchaseToken }  after buying, or to restore a purchase
//   { action: 'refresh' }                re-reads the purchases of this account that are due
// Secret (Supabase dashboard > Edge Functions > Secrets): PLAY_SERVICE_ACCOUNT, the JSON key of
// the Google Cloud service account invited in Play Console.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import {
  PACKAGE_NAME,
  PRODUCT_ID,
  accountHashOf,
  isDelivered,
  readSubscription,
  signedAssertion,
  type GoogleSubscription,
  type ServiceAccount,
} from './play.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers });

const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases`;

class PlayError extends Error {}

let cached: { token: string; until: number } | null = null;
async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  const secret = Deno.env.get('PLAY_SERVICE_ACCOUNT');
  if (!secret) throw new PlayError('NOT_CONFIGURED');
  const assertion = await signedAssertion(
    JSON.parse(secret) as ServiceAccount,
    Math.floor(Date.now() / 1000),
  );
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    console.error('google token', res.status, await res.text());
    throw new PlayError('NOT_CONFIGURED');
  }
  const { access_token, expires_in } = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };
  cached = { token: access_token, until: Date.now() + (expires_in - 120) * 1000 };
  return access_token;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '');
  const { data: caller } = await db.auth.getUser(jwt);
  if (!caller.user) return reply(401, { error: 'UNAUTHENTICATED' });
  const userId = caller.user.id;
  const accountHash = await accountHashOf(userId);

  const check = async (token: string) => {
    const auth = { Authorization: `Bearer ${await accessToken()}` };
    const path = encodeURIComponent(token);
    const res = await fetch(`${API}/subscriptionsv2/tokens/${path}`, { headers: auth });
    if (!res.ok) {
      console.error('google purchase', res.status, await res.text());
      throw new PlayError(
        res.status === 401 || res.status === 403
          ? 'NOT_CONFIGURED'
          : res.status < 500 && res.status !== 429
            ? 'INVALID_PURCHASE'
            : 'GOOGLE_UNAVAILABLE',
      );
    }
    const read = readSubscription((await res.json()) as GoogleSubscription, accountHash);
    if (!read.ok) throw new PlayError(read.error);
    const { row } = read;
    const save = async (acknowledged: boolean) => {
      const { error } = await db.rpc('sun_play_subscription_save', {
        p_user: userId,
        p_token: token,
        p_product: PRODUCT_ID,
        p_state: row.state,
        p_expires: row.expiresAt,
        p_auto: row.autoRenewing,
        p_test: row.test,
        p_acknowledged: acknowledged,
        p_linked: row.linkedToken,
        p_verified: row.verified,
      });
      if (!error) return;
      if (error.message === 'OTHER_ACCOUNT') throw new PlayError('OTHER_ACCOUNT');
      console.error('save', error.message);
      throw new PlayError('SAVE_FAILED');
    };
    // Stored first: confirming to Google a purchase that Sun did not keep would charge for nothing.
    await save(row.acknowledged);
    if (row.acknowledged || !isDelivered(row)) return;
    const ack = await fetch(`${API}/subscriptions/${PRODUCT_ID}/tokens/${path}:acknowledge`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: '{}',
    });
    // Not confirmed: the row stays due and the next opening of the app tries again.
    if (ack.ok) await save(true);
    else console.error('google acknowledge', ack.status, await ack.text());
  };

  const body = (await req.json().catch(() => ({}))) as { action?: string; purchaseToken?: unknown };
  try {
    if (body.action === 'verify') {
      const token = body.purchaseToken;
      if (typeof token !== 'string' || !/^[\w.-]{10,2000}$/.test(token))
        return reply(400, { error: 'INVALID_PURCHASE' });
      await check(token);
    } else if (body.action === 'refresh') {
      const { data, error } = await db.rpc('sun_play_subscription_due', { p_user: userId });
      if (error) throw new PlayError('SAVE_FAILED');
      for (const token of (data ?? []) as string[]) {
        try {
          await check(token);
        } catch (err) {
          // One old purchase with a problem never holds the others.
          console.error('refresh', err instanceof Error ? err.message : err);
        }
      }
    } else return reply(400, { error: 'UNKNOWN_ACTION' });
    return reply(200, { ok: true });
  } catch (err) {
    const code = err instanceof PlayError ? err.message : 'UNKNOWN';
    if (code === 'UNKNOWN') console.error(err);
    return reply(code === 'INVALID_PURCHASE' || code === 'OTHER_ACCOUNT' ? 409 : 503, {
      error: code,
    });
  }
});
