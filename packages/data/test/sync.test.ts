import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_TIMES,
  createGuardia,
  createRecord,
  holidayLookup,
  type Clock,
  type Cobro,
  type Holiday,
  type Institution,
} from '@sun/core';
import { LocalRepository, LockedError, SunDatabase, syncOnce } from '../src';
import { MemoryRemote } from './memory-remote';

const PY = { holidays: holidayLookup('PY') };
let n = 0;
const dbs: SunDatabase[] = [];

function clock(start: string): Clock & { advance(ms: number): void } {
  let t = Date.parse(start);
  return { now: () => new Date(t).toISOString(), advance: (ms) => void (t += ms) };
}

function device(c: Clock) {
  const db = new SunDatabase(`test-${++n}`);
  dbs.push(db);
  return { db, repo: new LocalRepository(db, c) };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

function ips(c: Clock): Institution {
  return createRecord(
    {
      name: 'IPS Ingavi',
      color: '#0D9488',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    },
    c,
  );
}

describe('offline-first repository', () => {
  it('writes land on the device and queue in the outbox', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { repo } = device(c);
    const inst = await repo.save('institutions', ips(c));
    await repo.saveGuardia(
      createGuardia(inst, { date: '2026-12-08', start: '07:00', end: '19:00' }, PY, c),
    );
    expect(await repo.list('guardias')).toHaveLength(1);
    expect(await repo.pendingChanges()).toBe(2);
  });

  it('soft delete hides the record but keeps it for sync', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { repo } = device(c);
    const inst = await repo.save('institutions', ips(c));
    const g = await repo.saveGuardia(
      createGuardia(inst, { date: '2026-12-01', start: '07:00', end: '19:00' }, PY, c),
    );
    c.advance(1000);
    await repo.removeGuardia(g.id);
    expect(await repo.list('guardias')).toHaveLength(0);
    expect((await repo.list('guardias', { includeDeleted: true }))[0]!.deletedAt).toBe(
      '2026-12-02T12:00:01.000Z',
    );
  });

  it('R12: a paid batch locks its guardias until the cobro is removed', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { repo } = device(c);
    const inst = await repo.save('institutions', ips(c));
    const g = await repo.saveGuardia(
      createGuardia(inst, { date: '2026-11-10', start: '07:00', end: '19:00' }, PY, c),
    );
    const cobro = await repo.save(
      'cobros',
      createRecord<Omit<Cobro, keyof import('@sun/core').SyncMeta>>(
        {
          institutionId: inst.id,
          period: '2026-11',
          paidOn: '2026-12-05',
          amountReceived: null,
          note: '',
        },
        c,
      ) as Cobro,
    );
    await expect(repo.update('guardias', g.id, { note: 'x' })).rejects.toBeInstanceOf(LockedError);
    await expect(repo.removeGuardia(g.id)).rejects.toBeInstanceOf(LockedError);
    // moving a free guardia into the paid month is refused too
    const free = await repo.saveGuardia(
      createGuardia(inst, { date: '2026-12-10', start: '07:00', end: '19:00' }, PY, c),
    );
    await expect(repo.update('guardias', free.id, { date: '2026-11-11' })).rejects.toBeInstanceOf(
      LockedError,
    );
    await repo.unmarkPaid(cobro);
    await expect(repo.update('guardias', g.id, { note: 'ok' })).resolves.toMatchObject({
      note: 'ok',
    });
  });
});

describe('sync with last write wins', () => {
  it('registering without signal and syncing later loses nothing', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const phone = device(c);
    remote.online = false;
    const inst = await phone.repo.save('institutions', ips(c));
    await phone.repo.saveGuardia(
      createGuardia(inst, { date: '2026-12-08', start: '07:00', end: '19:00' }, PY, c),
    );
    await expect(syncOnce(phone.db, remote, c)).rejects.toThrow('offline');
    expect(await phone.repo.pendingChanges()).toBe(2);

    remote.online = true;
    const r = await syncOnce(phone.db, remote, c);
    expect(r.pushed).toBe(2);
    expect(await phone.repo.pendingChanges()).toBe(0);
    expect(remote.all('guardias')[0]!.amount).toBe(960_000);

    // same account on the web sees the same data
    const web = device(c);
    await syncOnce(web.db, remote, c);
    expect(await web.repo.list('guardias')).toEqual(await phone.repo.list('guardias'));
  });

  it('editing on two devices: the newer edit wins and the other goes to the trash', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const a = device(c);
    const b = device(c);
    const inst = await a.repo.save('institutions', ips(c));
    await syncOnce(a.db, remote, c);
    await syncOnce(b.db, remote, c);

    c.advance(1000);
    await a.repo.update('institutions', inst.id, { name: 'IPS (A)' });
    c.advance(1000);
    await b.repo.update('institutions', inst.id, { name: 'IPS (B)' });

    await syncOnce(b.db, remote, c); // B pushes the newer edit
    const r = await syncOnce(a.db, remote, c); // A pushes an older one: server keeps B's
    expect(r.lost).toBe(1);
    expect((await a.repo.get('institutions', inst.id))!.name).toBe('IPS (B)');
    expect(remote.all('institutions')[0]!.name).toBe('IPS (B)');
    const trash = await a.db.trash.toArray();
    expect((trash[0]!.record as Institution).name).toBe('IPS (A)');
  });

  it('a deletion made offline syncs to the other device', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const a = device(c);
    const b = device(c);
    const inst = await a.repo.save('institutions', ips(c));
    await syncOnce(a.db, remote, c);
    await syncOnce(b.db, remote, c);
    c.advance(1000);
    await a.repo.remove('institutions', inst.id);
    await syncOnce(a.db, remote, c);
    await syncOnce(b.db, remote, c);
    expect(await b.repo.list('institutions')).toHaveLength(0);
  });

  it('pulls holidays edited on the server, incrementally', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const d = device(c);
    const h = (date: string, name: string) =>
      createRecord<Omit<Holiday, keyof import('@sun/core').SyncMeta>>(
        { countryCode: 'PY', date, name, kind: 'decree' },
        c,
      ) as Holiday;
    remote.seed('holidays', h('2027-06-14', 'Paz del Chaco (trasladado)'));
    expect((await syncOnce(d.db, remote, c)).pulled).toBe(1);
    expect((await syncOnce(d.db, remote, c)).pulled).toBe(0);
    remote.seed('holidays', h('2027-10-12', 'Decreto'));
    expect((await syncOnce(d.db, remote, c)).pulled).toBe(1);
    expect(await d.repo.list('holidays')).toHaveLength(2);
  });
});

describe('sync regressions', () => {
  it('keeps the server version on ties, including after the pull cursor moved past it', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const { db, repo } = device(c);
    const server = ips(c);
    remote.seed('institutions', server);
    await syncOnce(db, remote, c);

    await repo.update('institutions', server.id, { name: 'Offline edit at the same instant' });
    const report = await syncOnce(db, remote, c);
    expect(report.lost).toBe(1);
    expect(await repo.get('institutions', server.id)).toEqual(server);
    expect(await repo.pendingChanges()).toBe(0);
    expect((await db.trash.toArray())[0]?.record).toMatchObject({
      name: 'Offline edit at the same instant',
    });
  });

  it('reconciles an older push even when it yields no changes after the cursor', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const { db, repo } = device(c);
    const server = ips(c);
    remote.seed('institutions', server);
    await syncOnce(db, remote, c);
    c.advance(-1000);
    await repo.update('institutions', server.id, { name: 'Slower device clock' });

    expect((await syncOnce(db, remote, c)).lost).toBe(1);
    expect(await repo.get('institutions', server.id)).toEqual(server);
    expect(await repo.pendingChanges()).toBe(0);
  });

  it('scopes the profile ID, records, and queue to the local account', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const first = SunDatabase.forAccount('aaaaaaaa-0000-4000-8000-000000000001');
    const second = SunDatabase.forAccount('bbbbbbbb-0000-4000-8000-000000000002');
    dbs.push(first, second);

    const a = new LocalRepository(first, c);
    const b = new LocalRepository(second, c);
    const profile = await a.save(
      'profiles',
      createRecord({ displayName: 'Ana', countryCode: 'PY', locale: 'es-PY' }, c),
    );
    await a.save('institutions', ips(c));
    expect(profile.id).toBe(first.accountId);
    expect(await b.list('profiles')).toEqual([]);
    expect(await b.list('institutions')).toEqual([]);
    expect(await b.pendingChanges()).toBe(0);
  });

  it('fails a nonadvancing remote page without consuming it', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { repo, db } = device(c);
    const remote = new MemoryRemote();
    remote.seed('institutions', ips(c));
    const pull = remote.pull.bind(remote);
    remote.pull = async (entity, since, limit) => {
      const result = await pull(entity, since, limit);
      return { ...result, cursor: null };
    };

    await expect(syncOnce(db, remote, c)).rejects.toThrow('cursor');
    expect(await repo.list('institutions')).toEqual([]);
  });
});

describe('account sync confirmation', () => {
  it('retains queued changes when the account push is not confirmed', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const db = SunDatabase.forAccount('cccccccc-0000-4000-8000-000000000003');
    dbs.push(db);
    const repo = new LocalRepository(db, c);
    const remote = new MemoryRemote();
    const row = await repo.save('institutions', ips(c));
    remote.push = async () => [];
    await expect(syncOnce(db, remote, c)).rejects.toThrow('confirmation');
    expect(await repo.pendingChanges()).toBe(1);
    expect(await repo.get('institutions', row.id)).toEqual(row);
  });

  it('keeps a new edit queued when it arrives during the acknowledgement request', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { db, repo } = device(c);
    const remote = new MemoryRemote();
    const initial = await repo.save('institutions', ips(c));
    const originalPush = remote.push.bind(remote);
    remote.push = async (entity, rows) => {
      const result = await originalPush(entity, rows);
      c.advance(1000);
      await repo.update('institutions', initial.id, { name: 'Second edit' });
      return result;
    };

    await syncOnce(db, remote, c);
    expect((await repo.get('institutions', initial.id))?.name).toBe('Second edit');
    expect(await repo.pendingChanges()).toBe(1);
    expect(await db.trash.count()).toBe(0);

    remote.push = originalPush;
    await syncOnce(db, remote, c);
    expect(remote.all('institutions')[0]?.name).toBe('Second edit');
    expect(await repo.pendingChanges()).toBe(0);
  });

  it('updates a clean cached row without inventing a conflict', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { db, repo } = device(c);
    const remote = new MemoryRemote();
    const row = ips(c);
    remote.seed('institutions', row);
    await syncOnce(db, remote, c);
    c.advance(1000);
    remote.seed('institutions', { ...row, updatedAt: c.now(), name: 'Changed elsewhere' });

    await expect(syncOnce(db, remote, c)).resolves.toMatchObject({ lost: 0 });
    expect((await repo.get('institutions', row.id))?.name).toBe('Changed elsewhere');
    expect(await db.trash.count()).toBe(0);
  });
});
describe('late transaction visibility', () => {
  it('finds an earlier server timestamp that becomes visible after the last sync', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { db, repo } = device(c);
    const earlier = { ...ips(c), name: 'Earlier transaction' };
    const later = { ...ips(c), name: 'Later transaction' };
    let committed = false;
    const remote = new MemoryRemote();
    const originalPull = remote.pull.bind(remote);
    remote.pull = async (entity, since, limit) => {
      if (entity !== 'institutions') return originalPull(entity, since, limit);
      const rows = committed ? [earlier, later] : [later];
      const selected = rows
        .filter((row) => !since || (row.id === earlier.id ? '1' : '2') > since)
        .slice(0, limit);
      return {
        rows: selected as never[],
        cursor: selected.length ? (selected.at(-1)!.id === earlier.id ? '1' : '2') : since,
      };
    };
    await syncOnce(db, remote, c);
    committed = true;
    await syncOnce(db, remote, c);
    expect((await repo.list('institutions')).map((row) => row.name).sort()).toEqual([
      'Earlier transaction',
      'Later transaction',
    ]);
  });
});
