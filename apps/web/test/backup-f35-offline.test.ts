import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore, ValidationException } from '../src/data/store';

const dbs: SunDatabase[] = [];

function createStore(opts?: { accountId?: string | null; now?: string }) {
  const db = new SunDatabase(`sun-f35-${crypto.randomUUID()}`, opts?.accountId ?? null);
  dbs.push(db);
  const clockNow = opts?.now ?? '2026-12-16T12:00:00.000Z';
  return new SunStore({
    db,
    clock: { now: () => clockNow },
    nativeBridge: null,
    nowDate: () => new Date(clockNow),
  });
}

const BASE_RATES = {
  diurna: { semana: 50_000, finde: 60_000, feriado: 80_000 },
  nocturna: { semana: 65_000, finde: 75_000, feriado: 90_000 },
};

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('F3-5 offline backup export/import round-trip', () => {
  it('preserves 2027+ manual holidayOverride and protected snapshots across replace and merge even after rate changes', async () => {
    const source = createStore();
    await source.refresh();
    const inst = await source.saveInstitution({
      name: 'Hospital Ficticio',
      color: '#0D9488',
      rates: BASE_RATES,
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const manualHoliday = await source.saveGuardia(inst.id, {
      date: '2027-01-01',
      start: '07:00',
      end: '19:00',
      holidayOverride: 'feriado',
      bonificacion: 40_000,
      note: 'Año Nuevo manual',
    });
    const regular2027 = await source.saveGuardia(inst.id, {
      date: '2027-01-02',
      start: '07:00',
      end: '19:00',
      holidayOverride: null,
    });
    expect(manualHoliday.tipoDia).toBe('feriado');
    expect(manualHoliday.holidayOverride).toBe('feriado');
    expect(manualHoliday.amount).toBe(1_000_000); // 12 * 80_000 + 40_000
    expect(regular2027.tipoDia).toBe('finde'); // 2027-01-02 is Saturday
    expect(regular2027.amount).toBe(720_000); // 12 * 60_000

    const backupJson = await source.exportBackupJson();

    // Import with replace: true into a fresh store
    const replaced = createStore();
    await replaced.refresh();
    const summary = await replaced.importBackupJson(backupJson, { replace: true });
    expect(summary).toEqual({ institutions: 1, guardias: 2, cobros: 0 });
    expect(replaced.getSnapshot().guardias.find((g) => g.id === manualHoliday.id)).toMatchObject({
      date: '2027-01-01',
      tipoDia: 'feriado',
      holidayOverride: 'feriado',
      rate: 80_000,
      suggestedAmount: 1_000_000,
      bonificacion: 40_000,
      amount: 1_000_000,
    });

    // Raise institution rates in the backup and import via merge (replace: false)
    const editedBackup = JSON.parse(backupJson);
    editedBackup.institutions[0].rates.diurna.feriado = 120_000;
    const merged = createStore();
    await merged.refresh();
    await merged.importBackupJson(JSON.stringify(editedBackup), { replace: false });
    const importedShift = merged.getSnapshot().guardias.find((g) => g.id === manualHoliday.id);
    expect(importedShift).toMatchObject({
      tipoDia: 'feriado',
      holidayOverride: 'feriado',
      rate: 80_000,
      amount: 1_000_000,
    });

    // Editing only the note after import must keep the protected snapshot and holidayOverride intact
    const afterNoteEdit = await merged.saveGuardia(
      inst.id,
      {
        date: '2027-01-01',
        start: '07:00',
        end: '19:00',
        note: 'Nota atualizada após restore',
      },
      manualHoliday.id,
    );
    expect(afterNoteEdit).toMatchObject({
      tipoDia: 'feriado',
      holidayOverride: 'feriado',
      rate: 80_000,
      amount: 1_000_000,
      note: 'Nota atualizada após restore',
    });
  });

  it('merges without deleting local-only records, archives overwritten versions in trash, and replaces cleanly', async () => {
    const local = createStore({ now: '2026-12-16T12:00:00.000Z' });
    await local.refresh();
    const localOnly = await local.saveInstitution({
      name: 'Local Only',
      color: '#1D4ED8',
      rates: BASE_RATES,
      times: DEFAULT_TIMES,
      diaPago: 5,
    });
    const shared = await local.saveInstitution({
      name: 'Shared Original',
      color: '#0D9488',
      rates: BASE_RATES,
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const remoteSource = createStore({ now: '2026-12-16T11:00:00.000Z' });
    await remoteSource.refresh();
    const incomingNew = await remoteSource.saveInstitution({
      name: 'Incoming New',
      color: '#7C3AED',
      rates: BASE_RATES,
      times: DEFAULT_TIMES,
      diaPago: 15,
    });
    const backup = JSON.parse(await remoteSource.exportBackupJson());
    backup.institutions.push({ ...shared, name: 'Shared Updated From Backup' });

    // Merge mode keeps localOnly alive, adds incomingNew, and updates shared (archiving old version in trash)
    await local.importBackupJson(JSON.stringify(backup), { replace: false });
    const afterMerge = local.getSnapshot();
    expect(afterMerge.institutions.map((i) => i.name).sort()).toEqual([
      'Incoming New',
      'Local Only',
      'Shared Updated From Backup',
    ]);
    expect((await local.db.institutions.get(localOnly.id))?.deletedAt).toBeNull();
    expect((await local.db.trash.toArray()).some((entry) => entry.record.id === shared.id)).toBe(
      true,
    );

    // Replace mode soft-deletes localOnly (absent from backup) while preserving backup institutions
    await local.importBackupJson(JSON.stringify(backup), { replace: true });
    expect(
      local
        .getSnapshot()
        .institutions.map((i) => i.name)
        .sort(),
    ).toEqual(['Incoming New', 'Shared Updated From Backup']);
    expect((await local.db.institutions.get(localOnly.id))?.deletedAt).toBeTruthy();
    expect((await local.db.trash.toArray()).some((entry) => entry.record.id === localOnly.id)).toBe(
      true,
    );
    expect(local.getSnapshot().institutions.some((i) => i.id === incomingNew.id)).toBe(true);
  });

  it('rolls back atomically on mid-import failure in merge mode and rejects invalid payloads without mutating state', async () => {
    const store = createStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Existing Clinic',
      color: '#0D9488',
      rates: BASE_RATES,
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const shift = await store.saveGuardia(inst.id, {
      date: '2027-01-01',
      start: '07:00',
      end: '19:00',
      holidayOverride: 'feriado',
    });

    const beforeExport = await store.exportBackupJson();
    const beforeOutbox = await store.db.outbox.toArray();
    const beforeTrash = await store.db.trash.toArray();

    // 1. Invalid holidayOverride rejected with ValidationException
    const badHoliday = JSON.parse(beforeExport);
    badHoliday.guardias[0].holidayOverride = 'invalid_value';
    await expect(
      store.importBackupJson(JSON.stringify(badHoliday), { replace: false }),
    ).rejects.toBeInstanceOf(ValidationException);

    // 2. Structurally malformed item rejected with ValidationException (never raw TypeError)
    const malformedItem = JSON.parse(beforeExport);
    malformedItem.institutions.push({});
    await expect(
      store.importBackupJson(JSON.stringify(malformedItem), { replace: false }),
    ).rejects.toBeInstanceOf(ValidationException);

    // 3. Mid-transaction storage failure rolls back merge cleanly
    const incoming = JSON.parse(beforeExport);
    incoming.institutions.push({
      ...inst,
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Second Clinic',
    });
    incoming.guardias.push({
      ...shift,
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      institutionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      date: '2027-01-03',
    });

    const originalSave = store.repo.save.bind(store.repo);
    let calls = 0;
    vi.spyOn(store.repo, 'save').mockImplementation(async (...args) => {
      calls++;
      if (calls === 2) throw new Error('synthetic merge write failure');
      return originalSave(...args);
    });

    await expect(
      store.importBackupJson(JSON.stringify(incoming), { replace: false }),
    ).rejects.toThrow('synthetic merge write failure');

    expect(await store.exportBackupJson()).toBe(beforeExport);
    expect(await store.db.outbox.toArray()).toEqual(beforeOutbox);
    expect(await store.db.trash.toArray()).toEqual(beforeTrash);
    expect(store.getSnapshot().institutions).toHaveLength(1);
    expect(store.getSnapshot().guardias).toHaveLength(1);
  });

  it('normalizes imported profile id to the active accountId without creating a duplicate profile row', async () => {
    const accountId = '11111111-1111-4111-8111-111111111111';
    const otherProfileId = '22222222-2222-4222-8222-222222222222';
    const target = createStore({ accountId });
    await target.refresh();
    await target.saveProfile({ displayName: 'Dra. Original' });

    const source = createStore({ accountId: otherProfileId });
    await source.refresh();
    await source.saveProfile({ displayName: 'Dra. Backup' });
    const backupJson = await source.exportBackupJson();

    await target.importBackupJson(backupJson, { replace: false });

    const profiles = await target.db.profiles.toArray();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.id).toBe(accountId);
    expect(profiles[0]?.displayName).toBe('Dra. Backup');
    expect((await target.db.trash.toArray()).some((entry) => entry.entity === 'profiles')).toBe(
      true,
    );
  });
});
