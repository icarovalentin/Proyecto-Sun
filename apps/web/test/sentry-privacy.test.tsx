// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import * as Sentry from '@sentry/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES, type Guardia } from '@sun/core';
import { SunDatabase, SupabaseRemote } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { FinanzasScreen } from '../src/screens/FinanzasScreen';
import { maskText, safeUrl, sentryOptions } from '../src/sentryPrivacy';

// Fictional data only. The transport is fake, so nothing leaves this process.
const USER_ID = '11111111-1111-4111-8111-111111111111';
const SHIFT_ID = '22222222-2222-4222-8222-222222222222';
const EMAIL = 'persona.ficticia@example.invalid';
const INSTITUTION = 'Clínica Ficticia';
const INVITE = 'ab'.repeat(32);
const b64 = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '');
const TOKEN = `${b64({ alg: 'HS256' })}.${b64({ sub: USER_ID, exp: 4102444800 })}.firma`;
const PERSONAL = [USER_ID, SHIFT_ID, EMAIL, INSTITUTION, INVITE, TOKEN];

type SentEvent = Sentry.ErrorEvent;
const sent: unknown[] = [];

/** Sends everything pending and returns the last error event plus the raw envelope. */
async function report(error: unknown = new TypeError('falla ficticia')) {
  Sentry.captureException(error);
  return lastReport();
}

async function lastReport() {
  await Sentry.flush(1000);
  const envelope = sent.at(-1) as [unknown, [[{ type: string }, SentEvent]]] | undefined;
  if (!envelope) throw new Error('no report was sent');
  return { raw: JSON.stringify(envelope), event: envelope[1][0][1] };
}

function expectNoPersonalData(raw: string) {
  for (const value of PERSONAL) expect(raw).not.toContain(value);
}

describe('Sentry reports without personal data', () => {
  const realFetch = globalThis.fetch;

  beforeAll(() => {
    // The SDK wraps the fetch it finds at init, so the stub goes first.
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/auth/v1/token')
        ? {
            access_token: TOKEN,
            refresh_token: 'refresh',
            token_type: 'bearer',
            expires_in: 3600,
            user: { id: USER_ID, email: EMAIL, aud: 'authenticated' },
          }
        : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    Sentry.init({
      ...sentryOptions('https://fake@o1.ingest.sentry.io/1', 'production'),
      transport: () => ({
        send: async (envelope) => {
          sent.push(envelope);
          return {};
        },
        flush: async () => true,
      }),
    });
  });

  beforeEach(() => {
    sent.length = 0;
    window.history.replaceState(null, '', '/');
    const scope = Sentry.getIsolationScope();
    scope.clearBreadcrumbs();
    scope.setUser(null);
  });

  afterEach(cleanup);

  afterAll(async () => {
    await Sentry.close();
    globalThis.fetch = realFetch;
  });

  it('still sends the error with its type, message and stack', async () => {
    const { event } = await report();
    const exception = event.exception?.values?.[0];
    expect(exception).toMatchObject({ type: 'TypeError', value: 'falla ficticia' });
    expect(exception?.stacktrace?.frames?.length).toBeGreaterThan(0);
    expect(exception?.stacktrace?.frames?.at(-1)).toMatchObject({
      filename: expect.stringContaining('.test.tsx'),
      lineno: expect.any(Number),
    });
    expect(event.environment).toBe('production');
    expect(event.request?.headers).toEqual({ 'User-Agent': navigator.userAgent });
  });

  it('asks Sentry not to infer the IP address', async () => {
    const { event } = await report();
    expect(event.sdk?.settings).toEqual({ infer_ip: 'never' });
  });

  it('leaves out institution and amount after tapping a shift in Finanzas', async () => {
    const db = new SunDatabase(`sentry-${crypto.randomUUID()}`);
    const store = new SunStore({ db, nowDate: () => new Date('2026-12-02T12:00:00Z') });
    try {
      await store.refresh();
      const rate = { semana: 50000, finde: 50000, feriado: 50000 };
      const institution = await store.saveInstitution({
        name: INSTITUTION,
        color: '#123456',
        rates: { diurna: rate, nocturna: rate },
        times: DEFAULT_TIMES,
        diaPago: 10,
      });
      const shift = await store.saveGuardia(institution.id, {
        date: '2026-12-14',
        start: '07:00',
        end: '19:00',
        tipo: 'regular',
      });
      await store.refresh();
      render(
        <SunProvider store={store}>
          <FinanzasScreen activeLens="guardias" onNavigate={() => {}} />
        </SunProvider>,
      );
      fireEvent.click(screen.getByLabelText(/Clínica Ficticia.*600\.000/));
      fireEvent.click(screen.getByTitle(INSTITUTION));
      const { raw, event } = await report();
      expectNoPersonalData(raw);
      for (const value of [shift.id, '600.000', '07–19', '14 · ', '2026-12-14']) {
        expect(raw).not.toContain(value);
      }
      const clicks = event.breadcrumbs?.filter((b) => b.category === 'ui.click') ?? [];
      expect(clicks.length).toBeGreaterThan(0);
      expect(clicks.at(-1)?.message).toMatch(/b\.sol-fin-shift-name$/);
    } finally {
      cleanup();
      await db.delete();
    }
  });

  it('leaves out the account id and session after signing in and syncing', async () => {
    const client = createClient('https://proyecto.supabase.co', 'fake-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await client.auth.signInWithPassword({ email: EMAIL, password: 'clave-ficticia' });
    const remote = new SupabaseRemote(client, USER_ID);
    await remote.pull('guardias', null, 10);
    // The stub confirms nothing, so the push asks again for the shift by its id.
    await remote.push('guardias', [{ id: SHIFT_ID } as Guardia]);
    const { raw, event } = await report();
    expectNoPersonalData(raw);
    expect(event.breadcrumbs?.filter((b) => b.category === 'fetch').at(-1)?.data).toEqual({
      method: 'GET',
      url: 'https://proyecto.supabase.co/rest/v1/guardias',
      status_code: 200,
    });
  });

  it('cleans xhr addresses, navigation and the page address', async () => {
    Sentry.addBreadcrumb({
      category: 'xhr',
      data: { method: 'GET', url: `https://api.invalid/u/${USER_ID}?email=${EMAIL}` },
    });
    window.history.pushState(null, '', `/#/perfil?id=${USER_ID}`);
    window.history.pushState(null, '', `/ruta?token=${TOKEN}#access_token=${TOKEN}`);
    const { raw, event } = await report();
    expectNoPersonalData(raw);
    expect(event.breadcrumbs?.find((b) => b.category === 'xhr')?.data?.url).toBe(
      'https://api.invalid/u/[id]',
    );
    expect(event.breadcrumbs?.filter((b) => b.category === 'navigation').at(-1)?.data).toEqual({
      from: '/',
      to: '/ruta',
    });
    expect(event.request?.url).toBe(`${window.location.origin}/ruta`);
  });

  it('keeps only the level of console output and drops unknown breadcrumb content', async () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      Sentry.addBreadcrumb({
        category: 'console',
        level: 'error',
        message: `PDF de ${INSTITUTION}`,
        data: { arguments: [INSTITUTION, EMAIL], logger: 'console' },
      });
      Sentry.addBreadcrumb({ category: 'otro', message: INSTITUTION, data: { nota: EMAIL } });
      const { raw, event } = await report();
      expectNoPersonalData(raw);
      const entry = event.breadcrumbs?.find((b) => b.category === 'console');
      expect(entry).toMatchObject({ level: 'error' });
      expect(entry?.message).toBeUndefined();
      expect(entry?.data).toBeUndefined();
    } finally {
      silent.mockRestore();
    }
  });

  it('captures real console calls without their arguments', async () => {
    console.error('[Sun] PDF', new Error(`Informe de ${INSTITUTION}`), EMAIL);
    const { raw, event } = await report();
    expectNoPersonalData(raw);
    expect(event.breadcrumbs?.some((b) => b.category === 'console')).toBe(true);
  });

  it('masks ids, e-mails and tokens in error messages and linked errors', async () => {
    const cause = new Error('Authorization: Bearer clave-opaca-ficticia', {
      cause: new Error(`Sesión ${TOKEN} vencida`),
    });
    const { raw, event } = await report(
      new Error(`Guardia ${SHIFT_ID} de ${EMAIL} con ${INVITE}`, { cause }),
    );
    expectNoPersonalData(raw);
    const values = event.exception?.values?.map((item) => item.value);
    expect(values).toContain('Guardia [id] de [email] con [token]');
    expect(values).toContain('Authorization: Bearer [token]');
    expect(values).toContain('Sesión [token] vencida');
  });

  it('masks text messages', async () => {
    Sentry.captureMessage(`Cuenta ${USER_ID} ${EMAIL}`);
    const { raw, event } = await lastReport();
    expectNoPersonalData(raw);
    expect(event.message).toBe('Cuenta [id] [email]');
  });

  it('drops user, extra, tags and unknown contexts', async () => {
    Sentry.setUser({ id: USER_ID, email: EMAIL });
    Sentry.setTag('institucion', INSTITUTION);
    Sentry.setExtra('perfil', { email: EMAIL });
    Sentry.setContext('cuenta', { institucion: INSTITUTION });
    // A plain object, like the errors Supabase returns, is serialized into `extra`.
    const { raw, event } = await report({ code: '23505', details: `Key (email)=(${EMAIL})` });
    expectNoPersonalData(raw);
    for (const key of ['user', 'extra', 'tags']) expect(event).not.toHaveProperty(key);
    expect(Object.keys(event.contexts ?? {})).not.toContain('cuenta');
  });

  it('cleans the file address of each stack frame', async () => {
    const error = new Error('falla en la página');
    error.stack = `Error: falla\n    at abrir (https://sun.invalid/app.js?u=${USER_ID}#${TOKEN}:10:5)`;
    const { raw, event } = await report(error);
    expectNoPersonalData(raw);
    expect(event.exception?.values?.[0]?.stacktrace?.frames?.[0]?.filename).toBe(
      'https://sun.invalid/app.js',
    );
  });

  it('still blocks reports and breadcrumbs with an Equipos invite', async () => {
    Sentry.addBreadcrumb({
      category: 'navigation',
      data: { from: '/', to: `/#/equipos?invite=${INVITE}` },
    });
    const { event } = await report();
    expect(event.breadcrumbs ?? []).toEqual([]);
    sent.length = 0;
    window.history.replaceState(null, '', `/#/equipos?invite=${INVITE}`);
    Sentry.captureException(new Error('con invitación'));
    await Sentry.flush(1000);
    const types = (sent as [unknown, [{ type: string }][]][]).flatMap(([, items]) =>
      items.map(([header]) => header.type),
    );
    expect(types).not.toContain('event');
    expect(JSON.stringify(sent)).not.toContain(INVITE);
  });

  it('masks content quoted by JSON errors and addresses inside text', () => {
    expect(maskText(`Unexpected token 'C', "${INSTITUTION} "Sur""... is not valid JSON`)).toBe(
      `Unexpected token 'C', "[content]"... is not valid JSON`,
    );
    expect(maskText(`Failed https://a.invalid/x?name=${INSTITUTION.split(' ')[0]} ahora`)).toBe(
      'Failed https://a.invalid/x ahora',
    );
    expect(safeUrl('data:text/plain,Clinica')).toBe('data:');
    expect(maskText("Cannot read properties of undefined (reading 'date')")).toBe(
      "Cannot read properties of undefined (reading 'date')",
    );
  });
});
