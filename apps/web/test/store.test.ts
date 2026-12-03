import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { LockedError, SunDatabase } from '@sun/data';
import { SunStore, ValidationException } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock & { advance(ms: number): void } {
  let t = Date.parse(start);
  return {
    now: () => new Date(t).toISOString(),
    advance: (ms) => {
      t += ms;
    },
  };
}

function makeStore(clock: Clock, name = `sun-web-test-${++seq}`) {
  const db = new SunDatabase(name);
  dbs.push(db);
  return {
    db,
    name,
    store: new SunStore({ db, clock, nowDate: () => new Date('2026-12-02T12:00:00Z') }),
  };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('SunStore offline persistence (F1-11)', () => {
  it('resumes signup progress for the same account and never restarts a completed flow', async () => {
    const makeAccount = (id: string) => {
      const db = SunDatabase.forAccount(id);
      dbs.push(db);
      return new SunStore({ db });
    };
    const id = `signup-progress-${++seq}`;
    const account = makeAccount(id);
    expect((await account.refresh()).signupProgress).toBeNull();
    await account.saveSignupProgress('guardia');
    account.db.close();

    const reopened = makeAccount(id);
    expect((await reopened.refresh()).signupProgress).toBe('guardia');
    await reopened.saveSignupProgress('done');
    await reopened.saveSignupProgress('guardia');
    expect((await reopened.refresh()).signupProgress).toBe('done');
    expect((await makeAccount(`${id}-other`).refresh()).signupProgress).toBeNull();

    const { store: guest } = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await guest.saveSignupProgress('done');
    expect((await guest.refresh()).signupProgress).toBeNull();
  });

  it('keeps institutions, guardias, cobros and outbox across store reloads', async () => {
    const c = fakeClock('2026-12-02T12:00:00Z');
    const first = makeStore(c);
    await first.store.refresh();

    const ips = await first.store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const guardia = await first.store.saveGuardia(ips.id, {
      date: '2026-12-08',
      start: '07:00',
      end: '19:00',
    });
    expect(guardia.amount).toBe(960_000);
    expect(first.store.getSnapshot().pendingChanges).toBe(2);
    first.db.close();

    // Reopen the database on a fresh SunStore (simulates offline reload)
    const secondDb = new SunDatabase(first.name);
    dbs.push(secondDb);
    const reloaded = new SunStore({
      db: secondDb,
      clock: c,
      nowDate: () => new Date('2026-12-02T12:00:00Z'),
    });
    const snap = await reloaded.refresh();

    expect(snap.ready).toBe(true);
    expect(snap.institutions).toHaveLength(1);
    expect(snap.institutions[0]!.name).toBe('IPS Ingavi');
    expect(snap.guardias).toHaveLength(1);
    expect(snap.guardias[0]!.amount).toBe(960_000);
    expect(snap.batches).toHaveLength(1);
    expect(snap.batches[0]!.total).toBe(960_000);
    expect(snap.pendingChanges).toBe(2);
  });

  it('moveGuardia recalculates day type & fee and restoreGuardia undoes with newer timestamp', async () => {
    const c = fakeClock('2026-12-02T12:00:00Z');
    const { store } = makeStore(c);
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const original = await store.saveGuardia(ips.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
    });
    expect(original.tipoDia).toBe('semana');
    expect(original.amount).toBe(600_000);

    c.advance(1000);
    const { before, after } = await store.moveGuardia(original.id, '2026-12-08');
    expect(after.tipoDia).toBe('feriado');
    expect(after.holidayName).toBe('Virgen de Caacupé');
    expect(after.amount).toBe(960_000);

    c.advance(1000);
    const restored = await store.restoreGuardia(before);
    expect(restored.date).toBe('2026-12-01');
    expect(restored.tipoDia).toBe('semana');
    expect(restored.amount).toBe(600_000);
    expect(Date.parse(restored.updatedAt)).toBeGreaterThan(Date.parse(after.updatedAt));
  });

  it('enforces R12 paid-batch lock across moves and deletes until unmarked', async () => {
    const c = fakeClock('2026-12-02T12:00:00Z');
    const { store } = makeStore(c);
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    });
    const g = await store.saveGuardia(ips.id, {
      date: '2026-11-10',
      start: '07:00',
      end: '19:00',
    });
    const cobro = await store.markBatchPaid(ips.id, '2026-11', { paidOn: '2026-12-02' });

    await expect(store.moveGuardia(g.id, '2026-11-12')).rejects.toBeInstanceOf(LockedError);
    await expect(store.removeGuardia(g.id)).rejects.toBeInstanceOf(LockedError);

    await store.unmarkBatchPaid(cobro);
    const moved = await store.moveGuardia(g.id, '2026-11-14');
    expect(moved.after.tipoDia).toBe('finde');
  });

  it('validates invalid institution drafts', async () => {
    const c = fakeClock('2026-12-02T12:00:00Z');
    const { store } = makeStore(c);
    await store.refresh();

    await expect(
      store.saveInstitution({
        name: ' ',
        color: '#0F9D8A',
        rates: {
          diurna: { semana: 0, finde: null, feriado: null },
          nocturna: { semana: null, finde: null, feriado: null },
        },
        times: DEFAULT_TIMES,
        diaPago: 31,
      }),
    ).rejects.toBeInstanceOf(ValidationException);
  });
});
