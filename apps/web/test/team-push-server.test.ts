import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  buildPushData,
  sendPushes,
  type PushBatch,
} from '../../../supabase/functions/team-mail/push';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const secret = JSON.stringify({
  project_id: 'sun-test',
  client_email: 'push@sun-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});

const batch = (over: Partial<PushBatch> = {}): PushBatch => ({
  owner: 'u1',
  teamId: 't1',
  team: 'Urgencias',
  devices: ['phone-1'],
  notices: [
    {
      id: 'n1',
      kind: 'shift_assigned',
      clash: true,
      data: {
        role: 'Médico/a',
        startsAt: '2026-12-25T10:00:00Z',
        endsAt: '2026-12-25T22:00:00Z',
        ...{ amount: 960000 },
      },
    },
  ],
  ...over,
});

function setup(batches: PushBatch[], answers: Record<string, Response | Error>) {
  const store = {
    claim: vi.fn(async () => batches),
    release: vi.fn(async () => {}),
    forget: vi.fn(async () => {}),
  };
  const messages: { message: { fid: string; data: Record<string, string> } }[] = [];
  let assertion = '';
  const send = vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('oauth2')) {
      assertion = (init.body as URLSearchParams).get('assertion')!;
      return answers.token instanceof Response
        ? answers.token
        : new Response('{"access_token":"tk"}');
    }
    const body = JSON.parse(String(init.body));
    messages.push(body);
    const answer = answers[body.message.fid] ?? new Response('{"name":"m"}');
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { store, send, messages, assertion: () => assertion };
}

describe('team notices on the phone', () => {
  it('says what the mail says, without amounts, and what a tap opens', () => {
    const data = buildPushData(batch());
    expect(data).toMatchObject({ owner: 'u1', id: 'n1', team: 'Urgencias' });
    expect(data.title).toBe('Te asignaron una guardia');
    expect(data.body).toBe(
      'Viernes, 25 de diciembre, 07:00 a 19:00 · Médico/a\nOjo: ya tenés otra guardia en ese horario en tu calendario.',
    );
    expect(JSON.stringify(data)).not.toContain('960000');
    expect(JSON.parse(data.target!)).toEqual({
      teamId: 't1',
      kind: 'shift_assigned',
      data: { startsAt: '2026-12-25T10:00:00Z' },
    });
  });

  it('puts many notices in one, inside what Firebase accepts', () => {
    const { notices } = batch();
    const data = buildPushData(batch({ notices: Array(100).fill(notices[0]) }));
    expect(data.title).toBe('Tenés 100 avisos');
    expect(new TextEncoder().encode(JSON.stringify(data)).length).toBeLessThan(4096);
  });

  it('sends nothing and claims nothing without the key', async () => {
    const { store, send } = setup([batch()], {});
    expect(await sendPushes(undefined, store, send)).toBe(0);
    expect(store.claim).not.toHaveBeenCalled();
  });

  it('signs in as the service account and sends to every phone', async () => {
    const t = setup([batch({ devices: ['phone-1', 'phone-2'] })], {});
    expect(await sendPushes(secret, t.store, t.send)).toBe(2);
    expect(t.messages.map((m) => m.message.fid)).toEqual(['phone-1', 'phone-2']);
    const [head, claims, signature] = t.assertion().split('.');
    expect(
      verify(
        'RSA-SHA256',
        Buffer.from(`${head}.${claims}`),
        publicKey,
        Buffer.from(signature!, 'base64url'),
      ),
    ).toBe(true);
    expect(t.store.release).not.toHaveBeenCalled();
  });

  it('forgets a phone without the app, and keeps for later what Firebase could not take', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const gone = new Response('{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}', {
      status: 404,
    });
    const t = setup([batch({ devices: ['gone'] }), batch({ devices: ['down', 'gone2'] })], {
      gone,
      down: new Response('', { status: 503 }),
      gone2: new Error('network'),
    });
    expect(await sendPushes(secret, t.store, t.send)).toBe(0);
    expect(t.store.forget.mock.calls).toEqual([['gone']]);
    expect(t.store.release.mock.calls).toEqual([[['n1']]]);

    const half = setup([batch({ devices: ['ok', 'down'] })], {
      down: new Response('', { status: 503 }),
    });
    expect(await sendPushes(secret, half.store, half.send)).toBe(1);
    expect(half.store.release).not.toHaveBeenCalled();

    const token = setup([batch()], { token: new Response('', { status: 401 }) });
    await expect(sendPushes(secret, token.store, token.send)).rejects.toThrow('401');
    expect(token.store.release.mock.calls).toEqual([[['n1']]]);
  });
});
