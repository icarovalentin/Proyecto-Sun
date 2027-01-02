import { createClient, type Session } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { SupabaseRemote, toRow, toRowFor, type EntityMap } from '../src';

const accountA = 'aaaaaaaa-0000-4000-8000-000000000001';
const accountB = 'bbbbbbbb-0000-4000-8000-000000000002';
const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';
const third = '00000000-0000-4000-8000-000000000003';
const timestamp = '2026-12-02T12:00:00.000001+00:00';
const payment: EntityMap['cobros'] = {
  id: first,
  institutionId: second,
  period: '2026-12',
  paidOn: '2026-12-02',
  amountReceived: null,
  note: '',
  createdAt: new Date(timestamp).toISOString(),
  updatedAt: new Date(timestamp).toISOString(),
  deletedAt: null,
};
const calendar: EntityMap['validatedCalendars'] = {
  id: third,
  userId: accountA,
  version: 'v1',
  year: 2027,
  country: 'PY',
  entries: [{ date: '2027-01-01', name: 'Año Nuevo', kind: 'fixed' }],
  isComplete: true,
  createdAt: new Date(timestamp).toISOString(),
  updatedAt: new Date(timestamp).toISOString(),
  deletedAt: null,
};

function clientWithFetch(request: typeof fetch) {
  const client = createClient('https://sun.example.test', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: request },
  });
  const sessionFor = (id: string): Session => ({
    access_token: `synthetic-token-${id}`,
    refresh_token: 'synthetic-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    user: { id, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: timestamp },
  });
  let active = accountA;
  vi.spyOn(client.auth, 'getSession').mockImplementation(async () => ({
    data: { session: sessionFor(active) },
    error: null,
  }));
  return { client, switchTo: (id: string) => (active = id) };
}

describe('SupabaseRemote', () => {
  it('reads a synthetic page without Array.at', async () => {
    let calls = 0;
    const { client } = clientWithFetch(async () =>
      Response.json(calls++ === 0 ? [{ id: first, server_updated_at: timestamp }] : []),
    );
    const remote = new SupabaseRemote(client, accountA);
    const original = Object.getOwnPropertyDescriptor(Array.prototype, 'at')!;
    try {
      Object.defineProperty(Array.prototype, 'at', { ...original, value: undefined });
      const page = await remote.pull('institutions', null, 2);
      expect(page.rows).toHaveLength(1);
      expect(JSON.parse(page.cursor!)).toEqual([timestamp, first]);
      const empty = await remote.pull('institutions', page.cursor, 2);
      expect(empty.rows).toEqual([]);
      expect(empty.cursor).toBe(page.cursor);
    } finally {
      Object.defineProperty(Array.prototype, 'at', original);
    }
  });

  it('reads the current versions of some records without writing', async () => {
    const calls: { method: string; url: URL }[] = [];
    const { client } = clientWithFetch(async (input, init) => {
      calls.push({ method: init?.method ?? 'GET', url: new URL(String(input)) });
      return Response.json([{ id: first, user_id: accountA, deleted_at: timestamp }]);
    });
    const rows = await new SupabaseRemote(client, accountA).current('guardias', [first, second]);
    expect(rows).toEqual([{ id: first, deletedAt: new Date(timestamp).toISOString() }]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url.searchParams.get('user_id')).toBe(`eq.${accountA}`);
    expect(calls[0]!.url.searchParams.get('id')).toBe(`in.(${first},${second})`);
  });

  it('replays a timestamp-only cursor and reads all IDs at the same microsecond across pages', async () => {
    const received: URL[] = [];
    const dataset = [
      { id: first, server_updated_at: timestamp },
      { id: second, server_updated_at: timestamp },
      { id: third, server_updated_at: '2026-12-02T12:00:00.000002+00:00' },
    ];
    const { client } = clientWithFetch(async (url) => {
      const request = new URL(String(url));
      received.push(request);
      const filter = request.searchParams.get('or');
      const start = filter?.includes(first) ? 1 : 0;
      const limit = Number(request.searchParams.get('limit'));
      return Response.json(dataset.slice(start, start + limit));
    });
    const remote = new SupabaseRemote(client, accountA);

    const one = await remote.pull('institutions', timestamp, 1);
    const two = await remote.pull('institutions', one.cursor, 2);

    expect([...one.rows, ...two.rows].map((row) => row.id)).toEqual([first, second, third]);
    expect(received[0]?.searchParams.get('server_updated_at')).toBe(`gte.${timestamp}`);
    expect(received[1]?.searchParams.get('order')).toBe('server_updated_at.asc,id.asc');
    expect(received[1]?.searchParams.get('or')).toBe(
      `(server_updated_at.gt.${timestamp},and(server_updated_at.eq.${timestamp},id.gt.${first}))`,
    );
    expect(received[1]?.searchParams.get('user_id')).toBe(`eq.${accountA}`);
  });

  it('pins authorization across SDK fetch and refuses subsequent requests after switching accounts', async () => {
    const requests: RequestInit[] = [];
    const { client, switchTo } = clientWithFetch(async (url, init) => {
      expect(new URL(String(url)).host).toBe('sun.example.test');
      requests.push(init ?? {});
      return Response.json([]);
    });
    const session = vi.mocked(client.auth.getSession);
    const initial = await session();
    session.mockImplementationOnce(async () => {
      switchTo(accountB);
      return initial;
    });
    const remote = new SupabaseRemote(client, accountA);

    await remote.pull('guardias', null, 10);
    expect(new Headers(requests[0]?.headers).get('Authorization')).toBe(
      `Bearer synthetic-token-${accountA}`,
    );
    await expect(remote.pull('guardias', null, 10)).rejects.toThrow('account_session_changed');
    expect(requests).toHaveLength(1);
  });

  it('reads the canonical row when the server rejects an upsert version', async () => {
    const requests: URL[] = [];
    const serverRow = {
      id: first,
      name: 'Canonical',
      created_at: timestamp,
      updated_at: timestamp,
      server_updated_at: timestamp,
      deleted_at: null,
    };
    const { client } = clientWithFetch(async (url, init) => {
      requests.push(new URL(String(url)));
      return Response.json(init?.method === 'POST' ? [] : [serverRow]);
    });
    const remote = new SupabaseRemote(client, accountA);
    const [server] = await remote.pull('institutions', null, 1).then((page) => page.rows);

    const accepted = await remote.push('institutions', [{ ...server!, name: 'Rejected edit' }]);

    expect(accepted[0]?.name).toBe('Canonical');
    expect(requests[2]?.searchParams.get('id')).toBe(`in.(${first})`);
  });

  it('syncs validated calendars through validated_calendars with mapped columns', async () => {
    const requests: { path: string; url: URL; body?: Record<string, unknown>[] }[] = [];
    const serverRow = {
      ...toRowFor('validatedCalendars', calendar),
      user_id: accountA,
      server_updated_at: timestamp,
    };
    const { client } = clientWithFetch(async (url, init) => {
      const request = new URL(String(url));
      requests.push({
        path: request.pathname,
        url: request,
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>[]) : undefined,
      });
      return Response.json([serverRow]);
    });
    const remote = new SupabaseRemote(client, accountA);

    const [pushed] = await remote.push('validatedCalendars', [calendar]);
    expect(requests[0]?.path).toBe('/rest/v1/validated_calendars');
    expect(requests[0]?.body?.[0]).toMatchObject({
      country_code: 'PY',
      user_id: accountA,
      is_complete: true,
    });
    expect(requests[0]?.body?.[0]).not.toHaveProperty('country');
    expect(pushed).toMatchObject({ country: 'PY', userId: accountA, isComplete: true });

    const page = await remote.pull('validatedCalendars', null, 10);
    expect(requests[1]?.path).toBe('/rest/v1/validated_calendars');
    expect(requests[1]?.url.searchParams.get('user_id')).toBe(`eq.${accountA}`);
    expect(page.rows[0]).toMatchObject({ country: 'PY', userId: accountA });
  });

  it('confirms a payment through the legacy table when the RPC is absent', async () => {
    const paths: string[] = [];
    const serverRow = toRow(payment);
    const { client } = clientWithFetch(async (url, init) => {
      const path = new URL(String(url)).pathname;
      paths.push(path);
      expect(new Headers(init?.headers).get('Authorization')).toBe(
        `Bearer synthetic-token-${accountA}`,
      );
      if (path.endsWith('/rpc/sync_cobro')) {
        return Response.json({ code: 'PGRST202', message: 'Function not found' }, { status: 404 });
      }
      if (init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual([{ ...serverRow, user_id: accountA }]);
        return Response.json([]);
      }
      expect(new URL(String(url)).searchParams.get('user_id')).toBe(`eq.${accountA}`);
      return Response.json([serverRow]);
    });
    const remote = new SupabaseRemote(client, accountA);

    await expect(remote.push('cobros', [payment])).resolves.toEqual([payment]);
    expect(paths).toEqual(['/rest/v1/rpc/sync_cobro', '/rest/v1/cobros', '/rest/v1/cobros']);
  });

  it('never tries the legacy write when the RPC rejects a payment', async () => {
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({ code: '42501', message: 'Payment rejected' }, { status: 403 }),
    );
    const { client } = clientWithFetch(request);
    const remote = new SupabaseRemote(client, accountA);

    await expect(remote.push('cobros', [payment])).rejects.toThrow('push cobros');
    expect(request).toHaveBeenCalledTimes(1);
    expect(String(request.mock.calls[0]?.[0])).toContain('/rpc/sync_cobro');
  });

  it('sends removed partial payments first and returns the one the server refused as deleted', async () => {
    const at = new Date(timestamp).toISOString();
    const pago: EntityMap['pagos'] = {
      id: first,
      institutionId: third,
      period: '2026-12',
      paidOn: '2026-12-02',
      amount: 600,
      note: '',
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    };
    const removed = { ...pago, id: second, deletedAt: at };
    const sent: unknown[] = [];
    const { client } = clientWithFetch(async (_url, init) => {
      const rows = JSON.parse(String(init?.body)) as Record<string, unknown>[];
      sent.push(...rows.map((row) => row.id));
      return Response.json(rows.map((row) => ({ ...row, deleted_at: row.updated_at })));
    });

    const answer = await new SupabaseRemote(client, accountA).push('pagos', [pago, removed]);

    expect(sent).toEqual([second, first]);
    expect(answer.find((row) => row.id === first)).toEqual({ ...pago, deletedAt: at });
  });
});
