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
  type ValidatedCalendar,
} from '@sun/core';
import {
  guardiasBatchCommitKey,
  guardiasBatchReceiptKey,
  IncompleteGuardiasReceiptError,
  LocalRepository,
  liveCobroConflicts,
  LockedError,
  SunDatabase,
  syncOnce,
} from '../src';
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

/** Writes a record and queues it exactly as given, as an edit queued before a pull would be. */
async function queueAsIs<E extends 'institutions' | 'cobros'>(
  db: SunDatabase,
  entity: E,
  record: E extends 'cobros' ? Cobro : Institution,
) {
  await db.entityTable(entity).put(record as never);
  await db.outbox.add({ entity, id: record.id, queuedAt: record.updatedAt });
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

  it('a removal from a device whose clock runs behind still wins over the edit it removes', async () => {
    const ahead = clock('2026-12-22T14:01:00Z');
    const behind = clock('2026-12-22T14:00:00Z');
    const remote = new MemoryRemote();
    const a = device(ahead);
    const b = device(behind);
    const inst = await a.repo.save('institutions', ips(ahead));
    const g = await a.repo.saveGuardia(
      createGuardia(inst, { date: '2026-12-01', start: '07:00', end: '19:00' }, PY, ahead),
    );
    await syncOnce(a.db, remote, ahead);
    await syncOnce(b.db, remote, behind);
    behind.advance(15_000);
    await b.repo.removeGuardia(g.id);
    await b.repo.update('institutions', inst.id, { name: 'IPS (B)' });
    await syncOnce(b.db, remote, behind);
    await syncOnce(a.db, remote, ahead);
    for (const repo of [a.repo, b.repo]) {
      expect(await repo.list('guardias')).toHaveLength(0);
      expect((await repo.get('institutions', inst.id))!.name).toBe('IPS (B)');
    }
    expect(remote.all('guardias')[0]!.deletedAt).not.toBeNull();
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

  describe('a guardia deleted on another device', () => {
    async function twoDevices() {
      const c = clock('2026-12-02T12:00:00Z');
      const remote = new MemoryRemote();
      const a = device(c);
      const b = device(c);
      const inst = await a.repo.save('institutions', ips(c));
      const g = await a.repo.saveGuardia(
        createGuardia(inst, { date: '2026-12-01', start: '07:00', end: '19:00' }, PY, c),
      );
      await syncOnce(a.db, remote, c);
      await syncOnce(b.db, remote, c);
      c.advance(1000);
      await a.repo.removeGuardia(g.id);
      await syncOnce(a.db, remote, c);
      c.advance(1000);
      return { c, remote, a, b, g };
    }

    it('stays deleted when a device that did not know edits it later', async () => {
      const { c, remote, a, b, g } = await twoDevices();
      await b.repo.update('guardias', g.id, { note: 'editada sin señal' });
      const report = await syncOnce(b.db, remote, c);
      await syncOnce(a.db, remote, c);
      expect(report.lost).toBe(1);
      expect(remote.all('guardias')[0]!.deletedAt).not.toBeNull();
      for (const { db, repo } of [a, b]) {
        expect(await repo.list('guardias')).toHaveLength(0);
        expect(await db.outbox.count()).toBe(0);
      }
      expect((await b.db.trash.toArray()).map((t) => (t.record as { note: string }).note)).toEqual([
        'editada sin señal',
      ]);
    });

    it('stays deleted when an older app, which does not check, uploads its edit', async () => {
      const { c, remote, a, g } = await twoDevices();
      const edit = { ...g, note: 'editada en la versión 9', updatedAt: c.now() };
      expect((await remote.push('guardias', [edit]))[0]!.deletedAt).not.toBeNull();
      // Restoring from an older app sends it back as it was, and still works.
      await syncOnce(a.db, remote, c);
      expect(await a.repo.list('guardias')).toHaveLength(0);
      await remote.push('guardias', [{ ...g, updatedAt: c.now() }]);
      await syncOnce(a.db, remote, c);
      expect(await a.repo.list('guardias')).toHaveLength(1);
    });

    it.each([true, false])('comes back with its edit when restored (rule: %s)', async (rule) => {
      const { c, remote, a, b, g } = await twoDevices();
      remote.keepsDeletions = rule;
      await syncOnce(b.db, remote, c);
      const deleted = (await b.repo.get('guardias', g.id))!;
      await b.repo.restoreGuardiaIfUnchanged(
        { ...deleted, deletedAt: null, updatedAt: c.now() },
        deleted,
      );
      c.advance(1000);
      await b.repo.update('guardias', g.id, { note: 'de vuelta' });
      await syncOnce(b.db, remote, c);
      await syncOnce(a.db, remote, c);
      expect(await a.repo.list('guardias')).toMatchObject([{ id: g.id, note: 'de vuelta' }]);
      expect(await b.db.trash.count()).toBe(0);
    });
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

  it('syncs manual holidayOverride across devices and reverts back to automatic', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const phone = device(c);
    const web = device(c);

    const inst = await phone.repo.save('institutions', ips(c));
    const g = await phone.repo.saveGuardia(
      createGuardia(
        inst,
        { date: '2026-12-01', start: '07:00', end: '19:00', holidayOverride: 'feriado' },
        PY,
        c,
      ),
    );
    await syncOnce(phone.db, remote, c);
    await syncOnce(web.db, remote, c);

    expect(await web.repo.get('guardias', g.id)).toMatchObject({
      tipoDia: 'feriado',
      holidayOverride: 'feriado',
      amount: 960_000,
    });

    c.advance(1000);
    await web.repo.update('guardias', g.id, {
      holidayOverride: null,
      tipoDia: 'semana',
      holidayName: null,
      rate: 50_000,
      suggestedAmount: 600_000,
      amount: 600_000,
    });
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);

    expect(await phone.repo.get('guardias', g.id)).toMatchObject({
      tipoDia: 'semana',
      holidayOverride: null,
      amount: 600_000,
    });
  });

  it('queues validated calendars, syncs them, and soft-deletes on clear', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const phone = device(c);
    const web = device(c);
    const calendar: ValidatedCalendar = {
      id: '00000000-0000-4000-8000-000000000010',
      userId: 'local',
      version: 'v1',
      year: 2027,
      country: 'PY',
      entries: [{ date: '2027-06-14', name: 'Paz del Chaco', kind: 'decree' }],
      isComplete: true,
      createdAt: c.now(),
      updatedAt: c.now(),
      deletedAt: null,
    };

    await phone.repo.saveValidatedCalendar(calendar);
    expect(await phone.repo.pendingChanges()).toBe(1);
    expect((await syncOnce(phone.db, remote, c)).pushed).toBe(1);
    expect(remote.all('validatedCalendars')).toMatchObject([
      { country: 'PY', userId: 'local', isComplete: true },
    ]);

    await syncOnce(web.db, remote, c);
    expect(await web.repo.getValidatedCalendar('local', 'PY', 2027)).toMatchObject({
      version: 'v1',
    });

    c.advance(1000);
    await phone.repo.clearValidatedCalendar('local', 'PY', 2027);
    expect(await phone.repo.getValidatedCalendar('local', 'PY', 2027)).toBeNull();
    expect(await phone.repo.pendingChanges()).toBe(1);
    await syncOnce(phone.db, remote, c);
    await syncOnce(web.db, remote, c);

    expect(await web.repo.getValidatedCalendar('local', 'PY', 2027)).toBeNull();
    expect((await phone.db.validatedCalendars.get(calendar.id))?.deletedAt).toBeTruthy();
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

    // An edit queued with the same stamp as the server's version. Local writes now always stamp
    // after what the device holds, so the tie is written straight into the database.
    await queueAsIs(db, 'institutions', { ...server, name: 'Offline edit at the same instant' });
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
    // An edit older than the server's version, queued before this device saw that version.
    await queueAsIs(db, 'institutions', {
      ...server,
      name: 'Slower device clock',
      updatedAt: new Date(Date.parse(server.updatedAt) - 1000).toISOString(),
    });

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

  it('clears one account database and its queue without touching another account', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const first = SunDatabase.forAccount('aaaaaaaa-0000-4000-8000-000000000001');
    const second = SunDatabase.forAccount('bbbbbbbb-0000-4000-8000-000000000002');
    dbs.push(first, second);
    const a = new LocalRepository(first, c);
    const b = new LocalRepository(second, c);
    await a.save('institutions', ips(c));
    await b.save('institutions', ips(c));
    await first.outbox.clear();
    await first.institutions.clear();
    expect(await a.list('institutions')).toEqual([]);
    expect(await b.list('institutions')).toHaveLength(1);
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

describe('bonificación & atomic batch save sync', () => {
  it('fails closed if the commit record is malformed, mismatched, missing or incomplete', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { db, repo } = device(c);
    const inst = ips(c);
    const rows = (['2026-12-01', '2026-12-08'] as const).map((date) =>
      createGuardia(inst, { date, start: '07:00', end: '19:00' }, PY, c),
    );
    const key = 'damaged-receipt';
    const metaKey = guardiasBatchCommitKey(key);
    await repo.saveGuardias(rows, key);
    const initialOutbox = await db.outbox.toArray();
    const firstId = rows[0]!.id;
    for (const value of [
      '',
      '{',
      '{}',
      JSON.stringify({ key: 'another-operation', ids: rows.map((row) => row.id) }),
      JSON.stringify({ key, ids: [firstId] }),
      JSON.stringify({ key, ids: [firstId, firstId] }),
      JSON.stringify({ key, ids: [firstId, 'missing'] }),
    ]) {
      await db.meta.put({ key: metaKey, value });
      await expect(repo.findCommittedGuardiasBatch(key, 2)).rejects.toBeInstanceOf(
        IncompleteGuardiasReceiptError,
      );
      await expect(repo.saveGuardias(rows, key)).rejects.toBeInstanceOf(
        IncompleteGuardiasReceiptError,
      );
      expect((await db.meta.get(metaKey))?.value).toBe(value);
      expect(await db.guardias.count()).toBe(2);
      expect(await db.outbox.toArray()).toEqual(initialOutbox);
    }
    await db.meta.delete(metaKey);
    await expect(repo.saveGuardias(rows, key)).rejects.toBeInstanceOf(
      IncompleteGuardiasReceiptError,
    );
    await expect(
      repo.saveGuardias(rows, 'stale-key', { key: 'registro:pending-batch:v1', value: 'old' }),
    ).rejects.toThrow('Registro submission changed before commit');
    expect(await db.outbox.toArray()).toEqual(initialOutbox);
  });

  it('recovers the original batch if its receipt names existing guardias from another operation', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { db, repo } = device(c);
    const inst = ips(c);
    const shift = { date: '2026-12-01' as const, start: '07:00' as const, end: '19:00' as const };
    const first = createGuardia(inst, shift, PY, c);
    const other = createGuardia(inst, shift, PY, c);
    await repo.saveGuardias([first], 'first-operation');
    await repo.saveGuardias([other], 'second-operation');
    const outbox = await db.outbox.toArray();
    const receiptKey = guardiasBatchReceiptKey('first-operation');
    await db.meta.put({ key: receiptKey, value: JSON.stringify([other.id]) });
    const edited = { ...first, note: 'Edited after commit' };
    await db.guardias.put(edited);
    expect(await repo.findCommittedGuardiasBatch('first-operation', 1)).toEqual([edited]);
    await db.meta.delete(receiptKey);
    expect(await repo.saveGuardias([other], 'first-operation')).toEqual([edited]);
    expect(await db.guardias.count()).toBe(2);
    expect(await db.outbox.toArray()).toEqual(outbox);
  });

  it('syncs bonificación enable, edit and disable (0) across devices without data loss', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const remote = new MemoryRemote();
    const phone = device(c);
    const web = device(c);

    const inst = await phone.repo.save('institutions', ips(c));
    const g = await phone.repo.saveGuardia(
      createGuardia(
        inst,
        { date: '2026-12-01', start: '07:00', end: '19:00', bonificacion: 120_000 },
        PY,
        c,
      ),
    );
    await syncOnce(phone.db, remote, c);
    await syncOnce(web.db, remote, c);
    expect((await web.repo.get('guardias', g.id))?.bonificacion).toBe(120_000);
    expect((await web.repo.get('guardias', g.id))?.amount).toBe(720_000);

    // Disable bonificación on web -> sync back to phone
    c.advance(1000);
    await web.repo.saveGuardia({
      ...g,
      bonificacion: 0,
      suggestedAmount: 600_000,
      amount: 600_000,
      updatedAt: c.now(),
    });
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);
    expect((await phone.repo.get('guardias', g.id))?.bonificacion).toBe(0);
    expect((await phone.repo.get('guardias', g.id))?.amount).toBe(600_000);
  });

  it('saveGuardias is atomic when any guardia hits a paid batch lock', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { repo } = device(c);
    const inst = await repo.save('institutions', ips(c));
    await repo.save(
      'cobros',
      createRecord<Omit<Cobro, keyof import('@sun/core').SyncMeta>>(
        {
          institutionId: inst.id,
          period: '2026-11',
          paidOn: '2026-12-01',
          amountReceived: null,
          note: '',
        },
        c,
      ) as Cobro,
    );

    const pendingBefore = await repo.pendingChanges();
    const gOpen = createGuardia(inst, { date: '2026-12-05', start: '07:00', end: '19:00' }, PY, c);
    const gPaid = createGuardia(inst, { date: '2026-11-20', start: '07:00', end: '19:00' }, PY, c);
    await expect(repo.saveGuardias([gOpen, gPaid])).rejects.toBeInstanceOf(LockedError);
    expect(await repo.list('guardias')).toHaveLength(0);
    expect(await repo.pendingChanges()).toBe(pendingBefore);
  });

  it('saveGuardias persists idempotency marker in the same transaction and never duplicates on retry', async () => {
    const c = clock('2026-12-02T12:00:00Z');
    const { repo } = device(c);
    const inst = await repo.save('institutions', ips(c));
    const g1 = createGuardia(
      inst,
      { date: '2026-12-05', start: '07:00', end: '19:00', bonificacion: 50_000 },
      PY,
      c,
    );
    const first = await repo.saveGuardias([g1], 'idem-repo-1');
    const pendingAfterFirst = await repo.pendingChanges();

    // Retry with new generated IDs under the same idempotencyKey returns original committed records.
    const dupCandidate = createGuardia(
      inst,
      { date: '2026-12-05', start: '07:00', end: '19:00', bonificacion: 50_000 },
      PY,
      c,
    );
    const second = await repo.saveGuardias([dupCandidate], 'idem-repo-1');
    expect(second.map((g) => g.id)).toEqual(first.map((g) => g.id));
    expect(await repo.list('guardias')).toHaveLength(1);
    expect(await repo.pendingChanges()).toBe(pendingAfterFirst);
  });
});

describe('F3-4: the same batch marked as paid on two devices offline', () => {
  function cobro(c: Clock, institutionId: string, paidOn: string, note = ''): Cobro {
    return createRecord<Omit<Cobro, keyof import('@sun/core').SyncMeta>>(
      { institutionId, period: '2026-11', paidOn, amountReceived: null, note },
      c,
    ) as Cobro;
  }

  async function twoDevices() {
    const c = clock('2026-12-22T12:00:00Z');
    const remote = new MemoryRemote();
    const phone = device(c);
    const web = device(c);
    const inst = await phone.repo.save('institutions', ips(c));
    await syncOnce(phone.db, remote, c);
    await syncOnce(web.db, remote, c);
    return { c, remote, phone, web, inst };
  }

  it('keeps the older payment in the trash when it loses on push', async () => {
    const { c, remote, phone, web, inst } = await twoDevices();
    const older = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20', 'parcial'));
    c.advance(60_000);
    const newer = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);

    expect((await phone.repo.list('cobros')).map((x) => x.id)).toEqual([newer.id]);
    const trash = await phone.db.trash.toArray();
    expect(trash).toHaveLength(1);
    expect(trash[0]).toMatchObject({ entity: 'cobros', source: 'sync' });
    expect((trash[0]!.record as Cobro).id).toBe(older.id);
    expect((trash[0]!.record as Cobro).deletedAt).toBeNull();
  });

  it('keeps this device payment in the trash when a newer one arrives later', async () => {
    const { c, remote, phone, web, inst } = await twoDevices();
    const mine = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
    await syncOnce(phone.db, remote, c);
    c.advance(60_000);
    const other = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);

    expect((await phone.repo.list('cobros')).map((x) => x.id)).toEqual([other.id]);
    const trash = await phone.db.trash.toArray();
    expect(trash).toHaveLength(1);
    expect((trash[0]!.record as Cobro).id).toBe(mine.id);
    expect(trash[0]!.source).toBe('sync');
  });

  it('drops nothing into the trash when the other device only unmarked the batch', async () => {
    const { c, remote, phone, web, inst } = await twoDevices();
    const mine = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
    await syncOnce(phone.db, remote, c);
    await syncOnce(web.db, remote, c);
    c.advance(60_000);
    await web.repo.unmarkPaid((await web.repo.get('cobros', mine.id))!);
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);

    expect(await phone.repo.list('cobros')).toHaveLength(0);
    expect(await phone.db.trash.toArray()).toHaveLength(0);
  });

  it('sets nothing aside when the batch was unmarked and marked again on the other device', async () => {
    const { c, remote, phone, web, inst } = await twoDevices();
    const first = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
    await syncOnce(phone.db, remote, c);
    await syncOnce(web.db, remote, c);
    // The web goes offline; on the phone the batch is unmarked and marked again.
    c.advance(60_000);
    await phone.repo.unmarkPaid((await phone.repo.get('cobros', first.id))!);
    c.advance(60_000);
    const again = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
    await syncOnce(phone.db, remote, c);
    await syncOnce(web.db, remote, c);

    expect((await web.repo.list('cobros')).map((x) => x.id)).toEqual([again.id]);
    expect(await web.db.trash.count()).toBe(0);
  });

  it.each([
    ['the removal queued first', false],
    ['the chosen payment queued first', true],
  ])(
    'after "Usar este cobro" on one device, neither device warns again (%s)',
    async (_order, chosenFirst) => {
      const { c, remote, phone, web, inst } = await twoDevices();
      const older = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
      c.advance(60_000);
      const newer = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
      await syncOnce(web.db, remote, c);
      await syncOnce(phone.db, remote, c);
      const [setAside] = await phone.db.trash.toArray();
      expect((setAside!.record as Cobro).id).toBe(older.id);

      // The phone swaps them, as the Papelera does: the newer one goes, and the older one comes
      // back as a new payment created after that removal.
      c.advance(60_000);
      const removedAt = c.now();
      const at = new Date(Date.parse(removedAt) + 1).toISOString();
      const chosen: Cobro = {
        ...older,
        id: '7a1d1c2e-0000-4000-8000-00000000c0b0',
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
      };
      const removed = { ...newer, deletedAt: removedAt, updatedAt: removedAt };
      await phone.db.trash.delete(setAside!.seq!);
      // Queued as built (the stamps above already order them), in either queue order.
      if (chosenFirst) {
        await queueAsIs(phone.db, 'cobros', chosen);
        await queueAsIs(phone.db, 'cobros', removed);
      } else {
        await queueAsIs(phone.db, 'cobros', removed);
        await queueAsIs(phone.db, 'cobros', chosen);
      }
      await syncOnce(phone.db, remote, c);
      await syncOnce(web.db, remote, c);

      for (const side of [phone, web]) {
        expect((await side.repo.list('cobros')).map((x) => x.id)).toEqual([chosen.id]);
        expect(await side.db.trash.count()).toBe(0);
      }
    },
  );

  it('Robin: drops the old card when the payment that replaced it is unmarked and another marked', async () => {
    const { c, remote, phone, web, inst } = await twoDevices();
    const old = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
    c.advance(60_000);
    const newer = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);
    expect(await phone.db.trash.count()).toBe(1);

    // The phone is offline while the web unmarks the batch and marks it again.
    c.advance(60_000);
    await web.repo.unmarkPaid(newer);
    await syncOnce(web.db, remote, c);
    c.advance(60_000);
    await web.repo.save('cobros', cobro(c, inst.id, '2026-12-23'));
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);

    expect(await phone.repo.list('cobros')).toHaveLength(1);
    const trash = await phone.db.trash.toArray();
    expect(trash.some((item) => (item.record as Cobro).id === old.id)).toBe(false);
    expect(trash).toHaveLength(0);
  });

  it('Robin: interrupted pull after a remark, then a retry, leaves no card', async () => {
    const { c, remote, phone, web, inst } = await twoDevices();
    const old = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);
    c.advance(60_000);
    await web.repo.unmarkPaid(old);
    c.advance(60_000);
    const fresh = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
    await syncOnce(web.db, remote, c);
    const pull = remote.pull.bind(remote);
    remote.pull = (async (...args: Parameters<MemoryRemote['pull']>) => {
      if (args[0] === 'holidays') throw new Error('offline');
      return pull(...args);
    }) as MemoryRemote['pull'];
    await expect(syncOnce(phone.db, remote, c)).rejects.toThrow('offline');
    remote.pull = pull;
    await syncOnce(phone.db, remote, c);
    expect((await phone.repo.list('cobros')).map((x) => x.id)).toEqual([fresh.id]);
    const cards = await phone.db.trash.toArray();
    expect(
      cards.some((i) => (i.record as Cobro).id === old.id && i.source === 'sync' && !i.keptId),
    ).toBe(false);
  });

  it('Robin: the newer payment edited before the losing phone pulls still leaves the card', async () => {
    const { c, remote, phone, web, inst } = await twoDevices();
    const old = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
    await syncOnce(phone.db, remote, c);
    c.advance(60_000);
    const fresh = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
    await syncOnce(web.db, remote, c);
    c.advance(60_000);
    await web.repo.save('cobros', { ...fresh, note: 'edit', updatedAt: c.now() });
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);
    expect((await phone.repo.list('cobros')).map((x) => x.id)).toEqual([fresh.id]);
    expect((await phone.db.trash.toArray()).some((i) => (i.record as Cobro).id === old.id)).toBe(
      true,
    );
  });

  describe('a sync cut off at any step gives the same answer once it completes', () => {
    type Step = 'push' | 'pull cobros' | 'pull after cobros';
    function cutOnce(remote: MemoryRemote, step: Step) {
      const push = remote.push.bind(remote);
      const pull = remote.pull.bind(remote);
      let state: 'armed' | 'cutting' | 'done' = 'armed';
      remote.push = (async (...args: Parameters<MemoryRemote['push']>) => {
        // The server takes the rows, but the answer never reaches the phone.
        const saved = await push(...args);
        if (state === 'armed' && step === 'push') {
          state = 'done';
          throw new Error('offline');
        }
        return saved;
      }) as MemoryRemote['push'];
      remote.pull = (async (...args: Parameters<MemoryRemote['pull']>) => {
        const [entity, since] = args;
        if (state === 'cutting') {
          state = 'done';
          throw new Error('offline');
        }
        if (state === 'armed' && step === 'pull cobros' && entity === 'cobros') {
          // Only the first payment of the page is stored before the connection drops.
          state = 'cutting';
          return pull(entity, since, 1);
        }
        if (state === 'armed' && step === 'pull after cobros' && entity === 'holidays') {
          state = 'done';
          throw new Error('offline');
        }
        return pull(...args);
      }) as MemoryRemote['pull'];
    }

    async function syncUntilDone(side: { db: SunDatabase }, remote: MemoryRemote, c: Clock) {
      await syncOnce(side.db, remote, c).catch(() => undefined);
      await syncOnce(side.db, remote, c);
    }

    const steps: Step[] = ['push', 'pull cobros', 'pull after cobros'];

    it.each(steps)('a real conflict keeps its card (cut at %s)', async (step) => {
      const { c, remote, phone, web, inst } = await twoDevices();
      const older = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
      c.advance(60_000);
      const newer = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
      await syncOnce(web.db, remote, c);
      cutOnce(remote, step);
      await syncUntilDone(phone, remote, c);
      expect((await phone.repo.list('cobros')).map((x) => x.id)).toEqual([newer.id]);
      const conflicts = liveCobroConflicts(
        await phone.db.trash.toArray(),
        await phone.db.cobros.toArray(),
      );
      expect(conflicts.map((x) => x.lost.id)).toEqual([older.id]);
    });

    it.each(steps)('an unmark and a new mark leave no card (cut at %s)', async (step) => {
      const { c, remote, phone, web, inst } = await twoDevices();
      const first = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
      await syncOnce(phone.db, remote, c);
      await syncOnce(web.db, remote, c);
      c.advance(60_000);
      await web.repo.unmarkPaid((await web.repo.get('cobros', first.id))!);
      c.advance(60_000);
      await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
      await syncOnce(web.db, remote, c);
      // A local edit, so the phone also has something to push.
      c.advance(1_000);
      await phone.repo.save('institutions', { ...inst, name: 'IPS', updatedAt: c.now() });
      cutOnce(remote, step);
      await syncUntilDone(phone, remote, c);
      expect(await phone.db.trash.count()).toBe(0);
    });
  });

  it.each([
    ['the winner syncs first', true],
    ['the loser syncs first', false],
  ])(
    'either order: only the device whose payment lost gets the card (%s)',
    async (_n, webFirst) => {
      const { c, remote, phone, web, inst } = await twoDevices();
      const older = await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
      c.advance(60_000);
      await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
      const order = webFirst ? [web, phone] : [phone, web];
      for (const side of [...order, ...order]) await syncOnce(side.db, remote, c);
      const cards = (side: { db: SunDatabase }) =>
        Promise.all([side.db.trash.toArray(), side.db.cobros.toArray()]).then(([t, all]) =>
          liveCobroConflicts(t, all).map((x) => x.lost.id),
        );
      expect(await cards(phone)).toEqual([older.id]);
      expect(await cards(web)).toEqual([]);
    },
  );

  it('the rule reads only what is stored', () => {
    const base = cobro({ now: () => '2026-12-20T10:00:00Z' }, 'inst', '2026-12-20');
    const lost: Cobro = { ...base, id: 'lost' };
    const removedAt = '2026-12-22T10:00:00Z';
    const storedLost: Cobro = { ...lost, deletedAt: removedAt, updatedAt: removedAt };
    const item = {
      seq: 1,
      entity: 'cobros' as const,
      record: lost,
      lostAt: removedAt,
      source: 'sync' as const,
    };
    const winner = (createdAt: string, updatedAt = createdAt): Cobro => ({
      ...base,
      id: 'winner',
      createdAt,
      updatedAt,
    });
    // Replaced at the winner's moment, even after the winner was edited.
    expect(liveCobroConflicts([item], [storedLost, winner(removedAt)])).toHaveLength(1);
    expect(
      liveCobroConflicts([item], [storedLost, winner(removedAt, '2026-12-23T10:00:00Z')]),
    ).toHaveLength(1);
    // A payment created after the removal is a new mark, not a replacement.
    expect(liveCobroConflicts([item], [storedLost, winner('2026-12-22T10:00:01Z')])).toHaveLength(
      0,
    );
    // No active payment, or the set-aside payment active again.
    expect(liveCobroConflicts([item], [storedLost])).toHaveLength(0);
    expect(liveCobroConflicts([item], [lost, winner(removedAt)])).toHaveLength(0);
  });

  it('forgets a set-aside payment once its batch is unmarked', async () => {
    const { c, remote, phone, web, inst } = await twoDevices();
    await phone.repo.save('cobros', cobro(c, inst.id, '2026-12-20'));
    c.advance(60_000);
    const newer = await web.repo.save('cobros', cobro(c, inst.id, '2026-12-22'));
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);
    expect(await phone.db.trash.count()).toBe(1);

    c.advance(60_000);
    await web.repo.unmarkPaid((await web.repo.get('cobros', newer.id))!);
    await syncOnce(web.db, remote, c);
    await syncOnce(phone.db, remote, c);
    expect(await phone.db.trash.count()).toBe(0);
  });
});
