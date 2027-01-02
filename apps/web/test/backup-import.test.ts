import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES, isUuid } from '@sun/core';
import { LockedError, SunDatabase } from '@sun/data';
import { derivedUuid } from '../src/data/backupImport';
import { SunStore } from '../src/data/store';

const NOW = '2026-12-05T12:00:00.000Z';
const ACCOUNT_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const ACCOUNT_B = 'bbbbbbbb-0000-4000-8000-000000000002';
const dbs: SunDatabase[] = [];

async function openStore(accountId: string | null, name = 'import-guest') {
  const db = accountId ? SunDatabase.forAccount(accountId) : new SunDatabase(name);
  dbs.push(db);
  const store = new SunStore({ db, nativeBridge: null, clock: { now: () => NOW } });
  await store.init();
  return store;
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

const rates = (semana: number) => ({
  diurna: { semana, finde: null, feriado: null },
  nocturna: { semana: null, finde: null, feriado: null },
});
const draft = (name: string, semana = 50_000) => ({
  name,
  color: '#0D9488',
  rates: rates(semana),
  times: DEFAULT_TIMES,
  diaPago: 5,
});

async function filled(store: SunStore) {
  await store.saveProfile({ displayName: 'Ana' });
  const home = await store.saveInstitution(draft('IPS'));
  const other = await store.saveInstitution(draft('Migone', 90_000));
  const guardia = await store.saveGuardia(home.id, {
    date: '2026-11-03',
    start: '07:00',
    end: '19:00',
    tipo: 'cobertura',
    coberturaDe: 'Dr. Javier',
    institucionOriginalId: other.id,
  });
  const cobro = await store.markBatchPaid(home.id, '2026-11', { paidOn: '2026-12-05' });
  return { home, other, guardia, cobro };
}

describe('importing a backup', () => {
  it('leaves nothing to choose between when the file is what the app already has', async () => {
    const a = await openStore(ACCOUNT_A);
    const { guardia } = await filled(a);
    const same = await a.exportBackupJson();
    await a.importBackupJson(same);
    expect(await a.db.trash.count()).toBe(0);
    expect(await a.db.guardias.get(guardia.id)).toEqual(guardia);

    const edited = JSON.parse(same);
    edited.guardias[0].note = 'Otra nota';
    await a.importBackupJson(JSON.stringify(edited));
    expect((await a.db.trash.toArray()).map((item) => item.entity)).toEqual(['guardias']);
  });

  it('does not bring back a guardia deleted after the copy, unless it replaces everything', async () => {
    const a = await openStore(ACCOUNT_A);
    const { guardia } = await filled(a);
    const copy = JSON.parse(await a.exportBackupJson());
    copy.cobros = [];
    for (const cobro of await a.db.cobros.toArray()) await a.unmarkBatchPaid(cobro);
    await a.removeGuardia(guardia.id);
    const report = await a.importBackupJson(JSON.stringify(copy));
    expect(report.guardias).toBe(0);
    expect(a.getSnapshot().guardias).toHaveLength(0);
    expect(a.getSnapshot().deletedGuardias.map((g) => g.id)).toEqual([guardia.id]);

    await a.importBackupJson(JSON.stringify(copy), { replace: true });
    expect(a.getSnapshot().guardias.map((g) => g.id)).toEqual([guardia.id]);
  });

  it('gives the records of another account ids of their own, always the same ones', async () => {
    const a = await openStore(ACCOUNT_A);
    const { home, other, guardia, cobro } = await filled(a);
    const file = await a.exportBackupJson();

    const b = await openStore(ACCOUNT_B);
    await b.importBackupJson(file);
    await b.importBackupJson(file);

    const institutions = await b.db.institutions.toArray();
    expect(institutions.map((i) => i.name).sort()).toEqual(['IPS', 'Migone']);
    expect(institutions.map((i) => i.id)).not.toContain(home.id);
    expect(institutions.every((i) => isUuid(i.id))).toBe(true);
    const [copy] = await b.db.guardias.toArray();
    expect(await b.db.guardias.count()).toBe(1);
    expect(copy!.id).not.toBe(guardia.id);
    expect(copy!.amount).toBe(guardia.amount);
    expect(institutions.find((i) => i.id === copy!.institutionId)?.name).toBe('IPS');
    expect(institutions.find((i) => i.id === copy!.institucionOriginalId)?.name).toBe('Migone');
    const [paid] = await b.db.cobros.toArray();
    expect(paid!.id).not.toBe(cobro.id);
    expect(paid!.institutionId).toBe(copy!.institutionId);
    expect((await b.db.profiles.toArray()).map((p) => p.id)).toEqual([ACCOUNT_B]);
    expect(other.id).not.toBe(copy!.institucionOriginalId);
  });

  it("keeps the ids of the account's own backup", async () => {
    const a = await openStore(ACCOUNT_A);
    const { home, guardia } = await filled(a);
    const file = await a.exportBackupJson();
    await a.wipeLocalData();
    await a.importBackupJson(file);
    expect(await a.db.institutions.get(home.id)).toMatchObject({ name: 'IPS' });
    expect(await a.db.guardias.get(guardia.id)).toMatchObject({ amount: guardia.amount });
  });

  it('drops unknown fields and settings of the wrong type, and brings a far stamp back', async () => {
    const a = await openStore(ACCOUNT_A);
    const { home, guardia } = await filled(a);
    const file = JSON.parse(await a.exportBackupJson());
    file.institutions[0].user_id = 'x';
    file.institutions[0].surprise = { deep: true };
    file.guardias[0].isAdmin = true;
    file.guardias[0].updatedAt = '2099-01-01T00:00:00.000Z';
    file.guardias[0].hours = 9999;
    file.guardias[0].institucionOriginalId = 'cccccccc-0000-4000-8000-000000000003';
    file.prefs = { city: 7, profession: 'Médica', reminderQuietStart: '99:99', extra: 1 };
    await a.wipeLocalData();
    await a.importBackupJson(JSON.stringify(file));

    expect(await a.db.institutions.get(home.id)).not.toHaveProperty('surprise');
    expect(await a.db.institutions.get(home.id)).not.toHaveProperty('user_id');
    const saved = await a.db.guardias.get(guardia.id);
    expect(saved).not.toHaveProperty('isAdmin');
    expect(saved).toMatchObject({ hours: 12, updatedAt: NOW, institucionOriginalId: null });
    expect(a.getSnapshot().prefs).toMatchObject({
      city: '',
      profession: 'Médica',
    });
    expect(a.getSnapshot().prefs).not.toHaveProperty('extra');
  });

  it.each([
    ['a guardia without its amount', (f: Backup) => delete f.guardias[0]!.amount],
    ['a guardia with a text rate', (f: Backup) => (f.guardias[0]!.rate = '5')],
    ['a guardia with an unknown day type', (f: Backup) => (f.guardias[0]!.tipoDia = 'x')],
    ['a guardia of an institution that is not there', (f: Backup) => f.institutions.splice(0)],
    ['two records with the same id', (f: Backup) => f.guardias.push(f.guardias[0]!)],
    ['an invalid date', (f: Backup) => (f.guardias[0]!.createdAt = 'ayer')],
    ['a cobro of an invalid month', (f: Backup) => (f.cobros[0]!.period = '2026-13')],
    ['another version', (f: Backup) => (f.version = 2)],
  ])('refuses %s and changes nothing', async (_name, damage) => {
    const a = await openStore(ACCOUNT_A);
    await filled(a);
    const file = JSON.parse(await a.exportBackupJson()) as Backup;
    damage(file);
    const b = await openStore(ACCOUNT_B);
    await expect(b.importBackupJson(JSON.stringify(file))).rejects.toThrow('ajustes.importError');
    expect(await b.db.institutions.count()).toBe(0);
    expect(await b.db.outbox.count()).toBe(0);
  });

  it('derives stable and distinct UUIDs', () => {
    const ids = new Set(Array.from({ length: 5000 }, (_, i) => derivedUuid(`seed:${i}`)));
    expect(ids.size).toBe(5000);
    expect([...ids].every(isUuid)).toBe(true);
    expect(derivedUuid('seed:1')).toBe(derivedUuid('seed:1'));
  });
});

interface Backup {
  version: number;
  institutions: Record<string, unknown>[];
  guardias: Record<string, unknown>[];
  cobros: Record<string, unknown>[];
}

describe('money rules in the store', () => {
  it('recalculates a coverage with the rates of its original institution', async () => {
    const store = await openStore(null, 'recalc-cobertura');
    const home = await store.saveInstitution(draft('IPS'));
    const other = await store.saveInstitution(draft('Migone', 90_000));
    const guardia = await store.saveGuardia(home.id, {
      date: '2026-11-03',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dr. Javier',
      institucionOriginalId: other.id,
    });
    expect(guardia.amount).toBe(90_000 * 12);

    const request = { institutionId: home.id, period: '2026-11' };
    // Raising the rates of the institution it is registered at changes nothing for it.
    await store.saveInstitution(draft('IPS', 60_000), home.id);
    expect((await store.recalculateGuardiasWithCurrentRates(request)).preview).toEqual([]);

    await store.saveInstitution(draft('Migone', 100_000), other.id);
    const shown = await store.recalculateGuardiasWithCurrentRates(request);
    expect(shown.preview).toMatchObject([{ oldAmount: 1_080_000, newAmount: 1_200_000 }]);

    await store.saveInstitution(draft('Migone', 110_000), other.id);
    await expect(
      store.recalculateGuardiasWithCurrentRates({
        ...request,
        previewOnly: false,
        previewSnapshot: shown.previewSnapshot,
      }),
    ).rejects.toThrow('error.recalculate.ratesChanged');

    const again = await store.recalculateGuardiasWithCurrentRates(request);
    const applied = await store.recalculateGuardiasWithCurrentRates({
      ...request,
      previewOnly: false,
      previewSnapshot: again.previewSnapshot,
    });
    expect(applied.applied).toBe(1);
    expect(await store.db.guardias.get(guardia.id)).toMatchObject({
      amount: 1_320_000,
      rate: 110_000,
      suggestedAmount: 1_320_000,
      amountIsManual: false,
    });
  });

  it('removes an institution whole or not at all', async () => {
    const store = await openStore(null, 'remove-institution');
    const inst = await store.saveInstitution(draft('IPS'));
    const shift = { start: '07:00', end: '19:00' };
    await store.saveGuardia(inst.id, { date: '2026-10-05', ...shift });
    await store.saveGuardia(inst.id, { date: '2026-11-03', ...shift });
    await store.saveGuardia(inst.id, { date: '2026-12-01', ...shift });
    const cobro = await store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-05' });

    await expect(store.removeInstitution(inst.id)).rejects.toBeInstanceOf(LockedError);
    expect(store.getSnapshot().guardias).toHaveLength(3);
    expect((await store.refresh()).guardias).toHaveLength(3);

    await store.unmarkBatchPaid(cobro);
    await store.removeInstitution(inst.id);
    expect(store.getSnapshot().guardias).toHaveLength(0);
    expect(store.getSnapshot().institutions).toHaveLength(0);
  });
});
