// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SunDatabase } from '@sun/data';
import {
  accountHashOf as serverHashOf,
  readSubscription,
  signedAssertion,
} from '../../../supabase/functions/play-billing/play';
import { SunApp } from '../src/App';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunStore } from '../src/data/store';
import {
  accountHashOf,
  needsPersonalPlan,
  setBilling,
  type PersonalPlan,
  type SunBillingApi,
} from '../src/plan/personalPlan';

// EX-47: one institution is free; adding another asks for the Google Play subscription.

const dbs: SunDatabase[] = [];
let seq = 0;
beforeEach(() => localStorage.clear());
afterEach(async () => {
  cleanup();
  setBilling(undefined);
  for (const db of dbs.splice(0)) await db.delete();
});

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const off: Omit<PersonalPlan, 'userId'> = {
  limitAndroid: false,
  limitWeb: false,
  active: false,
  state: null,
  expiresAt: null,
  autoRenewing: false,
  check: false,
};
const paid = { active: true, state: 'ACTIVE', expiresAt: inDays(30), autoRenewing: true };

const institution = {
  name: 'IPS Ingavi',
  color: '#0F9D8A',
  diaPago: 10,
  rates: {
    diurna: { semana: 75000, finde: null, feriado: null },
    nocturna: { semana: null, finde: null, feriado: null },
  },
  times: { diurna: { start: '07:00', end: '19:00' }, nocturna: { start: '19:00', end: '07:00' } },
};

/** The server: `sun_personal_plan` answers `plan`, and play-billing runs `onVerify`. */
async function open(
  plan: Partial<PersonalPlan>,
  opts: { institutions?: number; route?: 'perfil' | 'ajustes'; verify?: () => string | null } = {},
) {
  const id = `personal-plan-${++seq}`;
  const server = { ...off, userId: id, ...plan };
  const invoke = vi.fn(async (_name: string, { body }: { body: { action: string } }) => {
    const error = body.action === 'verify' ? (opts.verify?.() ?? null) : null;
    if (error) return { data: null, error: { context: { json: async () => ({ error }) } } };
    if (body.action === 'verify') Object.assign(server, paid);
    return { data: { ok: true }, error: null };
  });
  const client = {
    rpc: vi.fn(async (name: string) =>
      name === 'sun_personal_plan'
        ? { data: { ...server }, error: null }
        : { data: null, error: { message: 'NOT_FOUND' } },
    ),
    functions: { invoke },
  };
  const db = SunDatabase.forAccount(id);
  dbs.push(db);
  const store = new SunStore({ db, nativeBridge: null });
  await store.refresh();
  for (let i = 0; i < (opts.institutions ?? 1); i++)
    await store.saveInstitution({ ...institution, name: `Hospital ${i + 1}` });
  await store.savePrefs({ gestureDemoDone: true });
  const user: AuthUser = { id, email: 'ana@example.com', name: 'Ana' };
  const auth = {
    configured: true,
    client,
    getUser: async () => user,
    watchCallbacks: () => () => {},
    isRecovering: () => false,
    subscribe: (cb: (next: AuthUser | null) => void) => {
      cb(user);
      return () => {};
    },
  } as unknown as AuthController;
  render(<SunApp initialRoute={opts.route ?? 'perfil'} store={store} auth={auth} remote={null} />);
  await waitFor(() => expect(client.rpc).toHaveBeenCalledWith('sun_personal_plan'));
  await act(async () => {});
  return { id, server, invoke, store };
}

function phone(over: Partial<SunBillingApi> = {}) {
  const purchase = { token: 'token-aaaaaaaa', pending: false, acknowledged: false };
  const subscribe = vi.fn(async () => ({ purchases: [purchase] }));
  const api = {
    product: vi.fn(async () => ({ price: '₲ 10.000' })),
    subscribe,
    purchases: vi.fn(async () => ({ purchases: [] as (typeof purchase)[] })),
    manage: vi.fn(async () => {}),
    ...over,
  };
  setBilling(api);
  return { api, buy: subscribe, purchase };
}

const addInstitution = async () =>
  fireEvent.click((await screen.findAllByRole('button', { name: /Agregar/ }))[0]!);
const form = () => screen.findByRole('button', { name: 'Guardar institución' });
const subscribe = () => screen.findByRole('button', { name: /Suscribirme por/ });

describe('personal plan', () => {
  it('stops nobody while the limit is off or there is no answer yet', () => {
    const plan = { ...off, userId: 'a' };
    expect(needsPersonalPlan(null, 3, true)).toBe(false);
    expect(needsPersonalPlan(plan, 3, true)).toBe(false);
    expect(needsPersonalPlan({ ...plan, limitAndroid: true }, 0, true)).toBe(false);
    expect(needsPersonalPlan({ ...plan, limitAndroid: true }, 1, true)).toBe(true);
    expect(needsPersonalPlan({ ...plan, limitAndroid: true }, 1, false)).toBe(false);
    const lapsed = { ...plan, ...paid, limitAndroid: true };
    expect(needsPersonalPlan({ ...lapsed, expiresAt: inDays(-1) }, 1, true)).toBe(false);
    expect(needsPersonalPlan({ ...lapsed, expiresAt: inDays(-4) }, 1, true)).toBe(true);
  });

  it('opens the form as always with the limit off', async () => {
    phone();
    await open({}, { institutions: 2 });
    await addInstitution();
    expect(await form()).toBeInTheDocument();
  });

  it('buys, confirms on the server and opens the form', async () => {
    const { api } = phone();
    const { id, invoke } = await open({ limitAndroid: true });
    await addInstitution();
    fireEvent.click(await subscribe());
    expect(await form()).toBeInTheDocument();
    expect(api.subscribe).toHaveBeenCalledWith({
      account: createHash('sha256').update(id).digest('hex'),
    });
    expect(invoke).toHaveBeenCalledWith('play-billing', {
      body: { action: 'verify', purchaseToken: 'token-aaaaaaaa' },
    });
  });

  it('keeps the institutions there are, plan or not', async () => {
    phone();
    await open({ limitAndroid: true }, { institutions: 2 });
    fireEvent.click(await screen.findByText('Hospital 2'));
    expect(await form()).toBeInTheDocument();
  });

  it('gives nothing when the person closes the window, pays later or the server refuses', async () => {
    const { buy, purchase } = phone();
    await open({ limitAndroid: true }, { verify: () => 'OTHER_ACCOUNT' });
    await addInstitution();
    buy.mockRejectedValueOnce({ code: 'CANCELED' });
    fireEvent.click(await subscribe());
    await waitFor(() => expect(buy).toHaveBeenCalledTimes(1));
    buy.mockResolvedValueOnce({ purchases: [{ ...purchase, pending: true }] });
    await waitFor(async () => expect(await subscribe()).toBeEnabled());
    fireEvent.click(await subscribe());
    expect(await screen.findByText(/Tu pago está pendiente/)).toBeInTheDocument();
    fireEvent.click(await subscribe());
    expect(await screen.findByText(/es de otra cuenta de Sun/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar institución' })).toBeNull();
  });

  it('finds a purchase the server had not seen', async () => {
    const { purchase } = phone();
    phone({ purchases: async () => ({ purchases: [purchase] }) });
    await open({ limitAndroid: true });
    await addInstitution();
    expect(await form()).toBeInTheDocument();
  });

  it('sends people to the Android app on the web, and shows the plan in Ajustes', async () => {
    await open({ limitWeb: true }, { route: 'ajustes' });
    fireEvent.click(await screen.findByRole('button', { name: 'Plan personal' }));
    expect(await screen.findByRole('link', { name: 'Abrir Sun en Google Play' })).toHaveAttribute(
      'href',
      expect.stringContaining('play.google.com'),
    );
  });
});

describe('play-billing', () => {
  const purchase = {
    subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
    externalAccountIdentifiers: { obfuscatedExternalAccountId: 'me' },
    lineItems: [
      {
        productId: 'sun_personal',
        expiryTime: '2027-01-29T00:00:00Z',
        autoRenewingPlan: { autoRenewEnabled: true },
      },
    ],
  };

  it('reads what Google answers and refuses what is not ours', () => {
    expect(readSubscription(purchase, 'me')).toEqual({
      ok: true,
      row: {
        state: 'ACTIVE',
        expiresAt: '2027-01-29T00:00:00Z',
        autoRenewing: true,
        test: false,
        acknowledged: false,
        linkedToken: null,
        verified: true,
      },
    });
    expect(readSubscription(purchase, 'other')).toEqual({ ok: false, error: 'OTHER_ACCOUNT' });
    expect(readSubscription({ ...purchase, lineItems: [{ productId: 'x' }] }, 'me')).toEqual({
      ok: false,
      error: 'INVALID_PURCHASE',
    });
  });

  it('knows the account by the same value as the app', async () => {
    expect(await serverHashOf('abc')).toBe(await accountHashOf('abc'));
  });

  it('signs the request for Google', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const key = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    const jwt = await signedAssertion({ client_email: 'sun@test', private_key: key }, 1000);
    const [head, body, signature] = jwt.split('.');
    expect(
      verify(
        'sha256',
        Buffer.from(`${head}.${body}`),
        publicKey,
        Buffer.from(signature!, 'base64url'),
      ),
    ).toBe(true);
    expect(JSON.parse(Buffer.from(body!, 'base64url').toString())).toMatchObject({
      iss: 'sun@test',
      exp: 4600,
    });
  });
});
