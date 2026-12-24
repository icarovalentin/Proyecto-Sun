import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { SunDatabase } from '@sun/data';
import { normalizeMonthlyGoal, SunStore } from '../src/data/store';

const databases: SunDatabase[] = [];

afterEach(async () => {
  for (const database of databases.splice(0)) await database.delete();
});

describe('monthly goal persistence contract', () => {
  it('keeps positive amounts and rejects zero or malformed values', () => {
    expect(normalizeMonthlyGoal(2_500_000)).toBe(2_500_000);
    expect(normalizeMonthlyGoal(0)).toBeNull();
    expect(normalizeMonthlyGoal(-1)).toBeNull();
    expect(normalizeMonthlyGoal(1.5)).toBeNull();
    expect(normalizeMonthlyGoal('2500000')).toBeNull();
  });

  it('keeps the saved goal after the app reloads', async () => {
    const db = new SunDatabase(`sun-goal-reload-${crypto.randomUUID()}`);
    databases.push(db);
    const first = new SunStore({
      db,
      nativeBridge: null,
      nowDate: () => new Date('2026-12-17T12:00:00Z'),
    });
    await first.refresh();
    await first.savePrefs({ monthlyGoal: 3_500_000 });

    const reloaded = new SunStore({
      db,
      nativeBridge: null,
      nowDate: () => new Date('2026-12-17T12:00:00Z'),
    });
    await reloaded.refresh();
    expect(reloaded.getSnapshot().prefs.monthlyGoal).toBe(3_500_000);
  });

  it('round-trips the goal through local preferences and JSON backup', async () => {
    const source = new SunStore({
      db: new SunDatabase(`sun-goal-contract-source-${crypto.randomUUID()}`),
      nativeBridge: null,
      nowDate: () => new Date('2026-12-17T12:00:00Z'),
    });
    databases.push(source.db);
    await source.refresh();
    await source.savePrefs({ monthlyGoal: 2_500_000 });
    expect(source.getSnapshot().prefs.monthlyGoal).toBe(2_500_000);

    const backup = await source.exportBackupJson();
    const target = new SunStore({
      db: new SunDatabase(`sun-goal-contract-target-${crypto.randomUUID()}`),
      nativeBridge: null,
      nowDate: () => new Date('2026-12-17T12:00:00Z'),
    });
    databases.push(target.db);
    await target.refresh();
    await target.importBackupJson(backup, { replace: true });
    expect(target.getSnapshot().prefs.monthlyGoal).toBe(2_500_000);
  });
});
