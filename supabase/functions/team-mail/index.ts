// Sends the team notices that nobody was told yet, to the phone and by mail, and tells Sun's own
// mailbox about new orders of the Equipos plan. The app calls it right after a change;
// it takes no input, so the caller chooses neither the address nor the text.
// Secrets (Supabase dashboard > Edge Functions > Secrets): SMTP_USER and SMTP_PASS for the mail,
// FCM_SERVICE_ACCOUNT (the whole JSON key of the Firebase service account) for the phone.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import nodemailer from 'npm:nodemailer@7.0.11';
import { buildMail, type MailBatch } from './message.ts';
import { buildOrderMail, type PlanOrderMail } from './order.ts';
import { sendPushes, type PushStore } from './push.ts';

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

const pushStore = (db: ReturnType<typeof createClient>): PushStore => ({
  async claim() {
    const { data, error } = await db.rpc('sun_team_push_claim');
    if (error) throw new Error(error.message);
    return data ?? [];
  },
  async release(ids) {
    await db.rpc('sun_team_push_release', { p_ids: ids });
  },
  async forget(device) {
    await db.rpc('sun_push_device_gone', { p_device: device });
  },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });

  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '');
  const { data: caller } = await db.auth.getUser(token);
  if (!caller.user) return reply(401, { error: 'UNAUTHENTICATED' });

  // The phone goes first and on its own: a problem there never holds the mail, nor the other way round.
  const pushed = await sendPushes(Deno.env.get('FCM_SERVICE_ACCOUNT'), pushStore(db)).catch(
    (err) => {
      console.error('push failed', err instanceof Error ? err.message : err);
      return 0;
    },
  );

  // Checked before claiming: without the account the notices have to stay unsent.
  const user = Deno.env.get('SMTP_USER');
  const pass = Deno.env.get('SMTP_PASS');
  if (!user || !pass) return reply(200, { sent: 0, pushed, configured: false });

  const { data, error } = await db.rpc('sun_team_mail_claim');
  if (error) {
    console.error('claim failed', error.message);
    return reply(500, { error: 'CLAIM_FAILED' });
  }
  // Supabase blocks 25 and 587 for functions; 465 is open.
  const smtp = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
  });
  let sent = 0;
  for (const batch of (data ?? []) as MailBatch[]) {
    try {
      await smtp.sendMail({
        from: { name: 'Sun', address: user },
        to: batch.email,
        ...buildMail(batch),
      });
      sent += 1;
    } catch (err) {
      console.error('mail failed', err instanceof Error ? err.message : err);
      await db.rpc('sun_team_mail_release', { p_ids: batch.notices.map((n) => n.id) });
    }
  }
  // On its own: a problem with the orders never holds the team notices, nor the other way round.
  const orders = await db.rpc('sun_plan_order_mail_claim');
  if (orders.error) console.error('order claim failed', orders.error.message);
  for (const order of (orders.data ?? []) as PlanOrderMail[]) {
    try {
      await smtp.sendMail({
        from: { name: 'Sun', address: user },
        to: user,
        replyTo: order.email,
        ...buildOrderMail(order),
      });
      sent += 1;
    } catch (err) {
      console.error('order mail failed', err instanceof Error ? err.message : err);
      await db.rpc('sun_plan_order_mail_release', { p_id: order.id });
    }
  }
  smtp.close();
  return reply(200, { sent, pushed, configured: true });
});
