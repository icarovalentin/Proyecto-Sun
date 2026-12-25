import 'fake-indexeddb/auto';
import { createClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGuardia,
  createRecord,
  DEFAULT_TIMES,
  holidayLookup,
  type Clock,
  type Institution,
} from '@sun/core';
import {
  LocalRepository,
  PushRejectedError,
  REJECTED_RETRY_MS,
  SunDatabase,
  SupabaseRemote,
  syncOnce,
  toRowFor,
  type EntityMap,
  type UserEntity,
} from '../src';
import { MemoryRemote } from './memory-remote';

const PY = { holidays: holidayLookup('PY') };
const dbs: SunDatabase[] = [];
let n = 0;

function clock(start: string): Clock & { advance(ms: number): void } {
  let t = Date.parse(start);
  return { now: () => new Date(t).toISOString(), advance: (ms) => void (t += ms) };
}

function device(c: Clock) {
  const db = new SunDatabase(`rejected-${++n}`);
  dbs.push(db);
  return { db, repo: new LocalRepository(db, c) };
}

function institution(c: Clock, name: string): Institution {
  return createRecord(
    {
      name,
      color: '#0D9488',
      rates: {
        diurna: { semana: 50_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    },
    c,
  );
}

/** Refuses a whole request when any of its rows is on the list, like one Postgres statement. */
class StrictRemote extends MemoryRemote {
  refused = new Set<string>();
  requests = 0;

  override async push<E extends UserEntity>(entity: E, rows: EntityMap[E][]) {
    this.requests++;
    if (rows.some((row) => this.refused.has(row.id))) throw new PushRejectedError(entity, '23514');
    return super.push(entity, rows);
  }
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('rows the server refuses', () => {
  it('one refused row does not hold back the other changes nor the download', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const a = device(c);
    const remote = new StrictRemote();
    const inst = await a.repo.save('institutions', institution(c, 'IPS'));
    const shifts = [];
    for (let day = 1; day <= 9; day++) {
      shifts.push(
        await a.repo.saveGuardia(
          createGuardia(inst, { date: `2026-12-0${day}`, start: '07:00', end: '19:00' }, PY, c),
        ),
      );
    }
    remote.refused.add(shifts[4]!.id);
    const elsewhere = institution(c, 'De otro aparato');
    remote.seed('institutions', elsewhere);

    const report = await syncOnce(a.db, remote, c);

    expect(report).toMatchObject({ pushed: 9, rejected: 1 });
    expect(remote.all('guardias')).toHaveLength(8);
    expect(await a.db.institutions.get(elsewhere.id)).toBeDefined();
    // The refused guardia stays on the device, counted as pending and marked as refused.
    expect(await a.db.guardias.get(shifts[4]!.id)).toEqual(shifts[4]);
    expect(await a.repo.pendingChanges()).toBe(1);
    expect(await a.repo.rejectedChanges()).toBe(1);
  });

  it('waits before sending a refused row again, and sends it at once after an edit', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const a = device(c);
    const remote = new StrictRemote();
    const inst = await a.repo.save('institutions', institution(c, 'IPS'));
    remote.refused.add(inst.id);
    await syncOnce(a.db, remote, c);
    remote.requests = 0;
    c.advance(60_000);
    expect(await syncOnce(a.db, remote, c)).toMatchObject({ pushed: 0, rejected: 0 });
    expect(remote.requests).toBe(0);

    remote.refused.clear();
    c.advance(REJECTED_RETRY_MS);
    expect(await a.repo.rejectedChanges()).toBe(0);
    expect(await syncOnce(a.db, remote, c)).toMatchObject({ pushed: 1, rejected: 0 });
    expect(await a.repo.pendingChanges()).toBe(0);

    remote.refused.add(inst.id);
    c.advance(1000);
    await a.repo.save('institutions', { ...inst, name: 'Mal', updatedAt: c.now() });
    await syncOnce(a.db, remote, c);
    remote.refused.clear();
    c.advance(1000);
    await a.repo.save('institutions', { ...inst, name: 'Bien', updatedAt: c.now() });
    expect(await a.repo.rejectedChanges()).toBe(0);
    expect(await syncOnce(a.db, remote, c)).toMatchObject({ pushed: 1 });
    expect(await a.repo.pendingChanges()).toBe(0);
    expect(remote.all('institutions')[0]?.name).toBe('Bien');
  });

  it('a failure that is not about the data still stops the round with everything queued', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const a = device(c);
    const remote = new MemoryRemote();
    await a.repo.save('institutions', institution(c, 'IPS'));
    remote.online = false;
    await expect(syncOnce(a.db, remote, c)).rejects.toThrow('offline');
    expect(await a.repo.pendingChanges()).toBe(1);
    expect(await a.repo.rejectedChanges()).toBe(0);
  });

  it('defaults filled in by the server are not a lost edit', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const a = device(c);
    const inst = await a.repo.save('institutions', institution(c, 'IPS'));
    const guardia = createGuardia(
      inst,
      { date: '2026-12-01', start: '07:00', end: '14:20' },
      PY,
      c,
    );
    delete guardia.bonificacion;
    delete guardia.tipo;
    await a.repo.saveGuardia(guardia);
    const remote = new MemoryRemote();
    const push = remote.push.bind(remote);
    vi.spyOn(remote, 'push').mockImplementation(async (entity, rows) =>
      (await push(entity, rows)).map((row) =>
        entity === 'guardias' ? { ...row, hours: 7.33, bonificacion: 0, tipo: 'regular' } : row,
      ),
    );
    expect(await syncOnce(a.db, remote, c)).toMatchObject({ pushed: 2, lost: 0 });
    expect(await a.db.trash.count()).toBe(0);
  });
});

describe('SupabaseRemote refusals', () => {
  const account = 'aaaaaaaa-0000-4000-8000-000000000001';
  function remoteAnswering(status: number, body: object) {
    const client = createClient('https://sun.example.test', 'test-key', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: async () => Response.json(body, { status }) },
    });
    vi.spyOn(client.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'synthetic', user: { id: account } } as never },
      error: null,
    });
    return new SupabaseRemote(client, account);
  }
  const row = { id: account, updatedAt: '2026-12-02T12:00:00.000Z', deletedAt: null } as never;

  it.each([
    ['guardias', '23514'],
    ['guardias', '42501'],
    ['guardias', '54000'],
    ['guardias', 'PGRST204'],
    ['cobros', '22023'],
    ['profiles', '23514'],
  ] as const)('%s refused with %s is a data problem', async (entity, code) => {
    const remote = remoteAnswering(400, { code, message: 'no' });
    await expect(remote.push(entity, [row])).rejects.toBeInstanceOf(PushRejectedError);
  });

  it.each([
    ['guardias', 'PGRST301'],
    ['guardias', '57014'],
    ['cobros', 'XX000'],
    // The account itself no longer exists or changed: nothing to set aside.
    ['profiles', '42501'],
    ['profiles', '23503'],
  ] as const)('%s failing with %s is not', async (entity, code) => {
    const error = await remoteAnswering(400, { code, message: 'no' })
      .push(entity, [row])
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(PushRejectedError);
  });

  it('every guardia of a batch carries the columns that cannot be null', () => {
    expect(toRowFor('guardias', { id: account })).toMatchObject({
      bonificacion: 0,
      tipo: 'regular',
    });
    expect(toRowFor('guardias', { id: account, bonificacion: 5, tipo: 'cobertura' })).toMatchObject(
      { bonificacion: 5, tipo: 'cobertura' },
    );
  });
});
