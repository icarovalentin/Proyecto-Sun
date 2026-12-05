import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';

it('stale refresh does not republish older state after a completed restore', async () => {
  const db = new SunDatabase('qa-race-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null });
  try {
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Ficticia',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const shift = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });
    await store.removeGuardia(shift.id);
    const tombstone = store.getSnapshot().deletedGuardias[0]!;

    let unblock!: () => void;
    let captured!: () => void;
    const gate = new Promise<void>((r) => (unblock = r));
    const ready = new Promise<void>((r) => (captured = r));
    const repo = (store as unknown as { repo: import('@sun/data').LocalRepository }).repo;
    const list = repo.list.bind(repo);
    let delay = true;
    const spy = vi
      .spyOn(repo, 'list')
      .mockImplementation(
        async (kind: Parameters<typeof list>[0], opts?: { includeDeleted?: boolean }) => {
          const rows = await list(kind, opts);
          if (kind === 'guardias' && delay) {
            delay = false;
            captured();
            await gate;
          }
          return rows;
        },
      );

    const stale = store.refresh();
    await ready;
    const restore = store.restoreGuardia(tombstone, tombstone);
    await vi.waitFor(async () => expect((await db.guardias.get(shift.id))?.deletedAt).toBe(null));
    unblock();
    await stale;
    await restore;

    expect((await db.guardias.get(shift.id))?.deletedAt).toBe(null);
    expect(store.getSnapshot().guardias.some((g) => g.id === shift.id)).toBe(true);
    expect(store.getSnapshot().deletedGuardias.some((g) => g.id === shift.id)).toBe(false);
    spy.mockRestore();
  } finally {
    await db.delete();
  }
});

it('publishes an earlier successful refresh when a later refresh fails', async () => {
  const db = new SunDatabase('qa-failed-refresh-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null });
  try {
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Clinica Alfa',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await db.institutions.put({ ...inst, name: 'Clinica Nova' });
    let release!: () => void;
    let captured!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ready = new Promise<void>((resolve) => (captured = resolve));
    const repo = (store as unknown as { repo: import('@sun/data').LocalRepository }).repo;
    const list = repo.list.bind(repo);
    let calls = 0;
    const spy = vi
      .spyOn(repo, 'list')
      .mockImplementation(
        async (kind: Parameters<typeof list>[0], opts?: { includeDeleted?: boolean }) => {
          if (kind !== 'institutions') return list(kind, opts);
          calls += 1;
          if (calls === 1) {
            const rows = await list(kind, opts);
            captured();
            await gate;
            return rows;
          }
          throw new Error('simulated later read failure');
        },
      );
    const older = store.refresh();
    await ready;
    const newer = store.refresh();
    release();
    await older;
    await expect(newer).rejects.toThrow('simulated later read failure');
    expect(store.getSnapshot().institutions.find((item) => item.id === inst.id)?.name).toBe(
      'Clinica Nova',
    );
    spy.mockRestore();
  } finally {
    vi.restoreAllMocks();
    await db.delete();
  }
});

it('serializes overlapping reads so a later refresh cannot publish an older snapshot', async () => {
  const db = new SunDatabase('qa-ordered-refresh-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null });
  try {
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Clinica Alfa',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    let release!: () => void;
    let captured!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ready = new Promise<void>((resolve) => (captured = resolve));
    const repo = (store as unknown as { repo: import('@sun/data').LocalRepository }).repo;
    const list = repo.list.bind(repo);
    let reads = 0;
    vi.spyOn(repo, 'list').mockImplementation(
      async (kind: Parameters<typeof list>[0], opts?: { includeDeleted?: boolean }) => {
        if (kind === 'institutions') {
          reads += 1;
          if (reads === 1) {
            captured();
            await gate;
          }
        }
        return list(kind, opts);
      },
    );
    const first = store.refresh();
    await ready;
    const second = store.refresh();
    await Promise.resolve();
    expect(reads).toBe(1);
    await db.institutions.put({ ...inst, name: 'Clinica Nova' });
    release();
    await Promise.all([first, second]);
    expect(reads).toBe(2);
    expect(store.getSnapshot().institutions.find((item) => item.id === inst.id)?.name).toBe(
      'Clinica Nova',
    );
  } finally {
    vi.restoreAllMocks();
    await db.delete();
  }
});

it('continues the refresh queue after an earlier read fails', async () => {
  const db = new SunDatabase('qa-recover-refresh-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null });
  try {
    await store.refresh();
    const repo = (store as unknown as { repo: import('@sun/data').LocalRepository }).repo;
    const list = repo.list.bind(repo);
    let fail = true;
    vi.spyOn(repo, 'list').mockImplementation(
      async (kind: Parameters<typeof list>[0], opts?: { includeDeleted?: boolean }) => {
        if (kind === 'institutions' && fail) {
          fail = false;
          throw new Error('first read failed');
        }
        return list(kind, opts);
      },
    );
    const first = store.refresh();
    const second = store.refresh();
    await expect(first).rejects.toThrow('first read failed');
    await expect(second).resolves.toMatchObject({ ready: true });
  } finally {
    vi.restoreAllMocks();
    await db.delete();
  }
});

it('releases a stalled refresh, completes a committed restore and ignores the late snapshot', async () => {
  const db = new SunDatabase('qa-stalled-refresh-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null, refreshTimeoutMs: 100 });
  try {
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Ficticia',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const shift = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });
    await store.removeGuardia(shift.id);
    const tombstone = store.getSnapshot().deletedGuardias[0]!;
    const repo = (store as unknown as { repo: import('@sun/data').LocalRepository }).repo;
    const list = repo.list.bind(repo);
    let release!: () => void;
    let captured!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ready = new Promise<void>((resolve) => (captured = resolve));
    let first = true;
    vi.spyOn(repo, 'list').mockImplementation(
      async (kind: Parameters<typeof list>[0], opts?: { includeDeleted?: boolean }) => {
        const rows = await list(kind, opts);
        if (kind === 'guardias' && first) {
          first = false;
          captured();
          await gate;
        }
        return rows;
      },
    );
    const restoreWrite = vi.spyOn(repo, 'restoreGuardiaIfUnchanged');
    const stalled = store.refresh();
    const stalledResult = expect(stalled).rejects.toThrow('Timed out while refreshing local data');
    await ready;
    const restored = store.restoreGuardia(tombstone, tombstone);
    await stalledResult;
    await restored;
    expect(restoreWrite).toHaveBeenCalledTimes(1);
    expect((await db.guardias.get(shift.id))?.deletedAt).toBeNull();
    expect(store.getSnapshot().guardias.some((g) => g.id === shift.id)).toBe(true);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.getSnapshot().guardias.some((g) => g.id === shift.id)).toBe(true);
    expect(store.getSnapshot().deletedGuardias.some((g) => g.id === shift.id)).toBe(false);
  } finally {
    vi.restoreAllMocks();
    await db.delete();
  }
});

it('acknowledges a saved institution and reconciles a timed-out post-commit refresh without rewriting', async () => {
  const db = new SunDatabase('qa-postcommit-save-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null, refreshTimeoutMs: 100 });
  try {
    await store.refresh();
    const repo = (store as unknown as { repo: import('@sun/data').LocalRepository }).repo;
    const list = repo.list.bind(repo);
    let release!: () => void;
    let captured!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ready = new Promise<void>((resolve) => (captured = resolve));
    let first = true;
    vi.spyOn(repo, 'list').mockImplementation(
      async (kind: Parameters<typeof list>[0], opts?: { includeDeleted?: boolean }) => {
        const rows = await list(kind, opts);
        if (kind === 'institutions' && first) {
          first = false;
          captured();
          await gate;
        }
        return rows;
      },
    );
    const writes = vi.spyOn(repo, 'save');
    const saving = store.saveInstitution({
      name: 'Fake postcommit',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await ready;
    const saved = await saving;
    expect((await db.institutions.get(saved.id))?.name).toBe('Fake postcommit');
    expect(writes).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().postCommitRefreshFailed).toBe(true);
    await store.refresh();
    expect(store.getSnapshot().postCommitRefreshFailed).toBe(false);
    expect(store.getSnapshot().institutions.some((item) => item.id === saved.id)).toBe(true);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.getSnapshot().institutions.some((item) => item.id === saved.id)).toBe(true);
    expect(writes).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    await db.delete();
  }
});

it('acknowledges a restored shift after a post-commit refresh timeout and reconciles it', async () => {
  const db = new SunDatabase('qa-postcommit-restore-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null, refreshTimeoutMs: 100 });
  try {
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Fake',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const shift = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });
    await store.removeGuardia(shift.id);
    const tombstone = store.getSnapshot().deletedGuardias[0]!;
    const repo = (store as unknown as { repo: import('@sun/data').LocalRepository }).repo;
    const list = repo.list.bind(repo);
    let release!: () => void;
    let captured!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ready = new Promise<void>((resolve) => (captured = resolve));
    let first = true;
    vi.spyOn(repo, 'list').mockImplementation(
      async (kind: Parameters<typeof list>[0], opts?: { includeDeleted?: boolean }) => {
        const rows = await list(kind, opts);
        if (kind === 'guardias' && first) {
          first = false;
          captured();
          await gate;
        }
        return rows;
      },
    );
    const writes = vi.spyOn(repo, 'restoreGuardiaIfUnchanged');
    const restoring = store.restoreGuardia(tombstone, tombstone);
    await ready;
    await expect(restoring).resolves.toMatchObject({ id: shift.id, deletedAt: null });
    expect(writes).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().postCommitRefreshFailed).toBe(true);
    await store.refresh();
    expect(store.getSnapshot().postCommitRefreshFailed).toBe(false);
    expect(store.getSnapshot().guardias.some((item) => item.id === shift.id)).toBe(true);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.getSnapshot().guardias.some((item) => item.id === shift.id)).toBe(true);
    expect(writes).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    await db.delete();
  }
});
