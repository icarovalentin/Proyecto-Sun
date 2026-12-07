import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { SunStore } from '../src/data/store';
import { SunDatabase } from '@sun/data';
import { systemClock, createRecord } from '@sun/core';
import type { Clock } from '@sun/core';

// Fake clock for deterministic tests
interface TestClock extends Clock {
  advance: (ms: number) => void;
}

function fakeClock(base = '2026-12-03T19:23:00.000Z'): TestClock {
  let current = new Date(base).getTime();
  return {
    now: () => new Date(current).toISOString(),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

function makeStore(clock: TestClock) {
  const db = new SunDatabase(`test-valores-${Date.now()}-${Math.random()}`);
  const store = new SunStore({ db, clock, nowDate: () => new Date(clock.now()) });
  return { store, db };
}

describe('Valores Mensais - Root Cause Regression (PS San Alberto)', () => {
  let store: SunStore;
  let db: SunDatabase;
  let clock: TestClock;

  beforeEach(async () => {
    clock = fakeClock('2026-12-03T19:23:00.000Z');
    const s = makeStore(clock);
    store = s.store;
    db = s.db;
    await store.refresh();

    // Add Paraguay holidays for April 2025 (feriados: 02/04, 03/04, 05/01, 05/15)
    await db.holidays.put(
      createRecord(
        {
          countryCode: 'PY',
          date: '2025-04-02',
          name: 'Feriado Abril 2',
          kind: 'decree',
        },
        systemClock,
      ),
    );
    await db.holidays.put(
      createRecord(
        {
          countryCode: 'PY',
          date: '2025-04-03',
          name: 'Feriado Abril 3',
          kind: 'decree',
        },
        systemClock,
      ),
    );
    await db.holidays.put(
      createRecord(
        {
          countryCode: 'PY',
          date: '2025-05-01',
          name: 'Dia do Trabalhador',
          kind: 'decree',
        },
        systemClock,
      ),
    );
    await db.holidays.put(
      createRecord(
        {
          countryCode: 'PY',
          date: '2025-05-15',
          name: 'Feriado Maio 15',
          kind: 'decree',
        },
        systemClock,
      ),
    );
    await db.holidays.put(
      createRecord(
        {
          countryCode: 'PY',
          date: '2025-06-12',
          name: 'Feriado Junho 12',
          kind: 'decree',
        },
        systemClock,
      ),
    );
  });

  it('reproduces the exact print: institution holiday=300004 -> batch april 10 guardias 12h -> summary shows excess -> fix rate -> preview recalculation shows corrections', async () => {
    // 1. Validate institution draft first (pre-confirmation) - check rate warning
    const instValidation = store.validateInstitutionDraft({
      name: 'PS San Alberto',
      color: '#FF0000',
      rates: {
        diurna: { semana: 30000, finde: 35000, feriado: 300004 }, // BUG: 300004 instead of 30000
        nocturna: { semana: 35000, finde: 40000, feriado: 42000 },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });
    expect(instValidation.rateWarning).toBeDefined(); // Should warn about 5x threshold
    expect(instValidation.rateWarning!.ratio).toBeGreaterThanOrEqual(5);

    // 2. Confirm and save institution (no warning in return, contract preserved)
    const inst = await store.saveInstitution({
      name: 'PS San Alberto',
      color: '#FF0000',
      rates: {
        diurna: { semana: 30000, finde: 35000, feriado: 300004 },
        nocturna: { semana: 35000, finde: 40000, feriado: 42000 },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });

    // 3. Validate batch first (pre-confirmation) - check batch rate warnings
    const batchValidation = await store.validateGuardiasBatch({
      institutionId: inst.id,
      dates: [
        '2025-04-02', // feriado
        '2025-04-03', // feriado
        '2025-04-04', // semana
        '2025-04-05', // finde
        '2025-04-06', // finde
        '2025-04-07', // semana
        '2025-04-08', // semana
        '2025-04-09', // semana
        '2025-04-10', // semana
        '2025-04-11', // semana
      ],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    // Check batch rate warnings for feriado dates (Feature 2)
    expect(batchValidation.batchRateWarnings.length).toBeGreaterThan(0);
    const feriadoWarning = batchValidation.batchRateWarnings.find((w) => w.tipoDia === 'feriado');
    expect(feriadoWarning).toBeDefined();
    expect(feriadoWarning!.rate).toBe(300004);
    expect(feriadoWarning!.baseRate).toBe(30000);
    expect(feriadoWarning!.ratio).toBe(10); // 300004 / 30000 ≈ 10

    // 4. Confirm and save batch (returns Guardia[] only, contract preserved)
    const guardias = await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: [
        '2025-04-02', // feriado
        '2025-04-03', // feriado
        '2025-04-04', // semana
        '2025-04-05', // finde
        '2025-04-06', // finde
        '2025-04-07', // semana
        '2025-04-08', // semana
        '2025-04-09', // semana
        '2025-04-10', // semana
        '2025-04-11', // semana
      ],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    expect(guardias).toHaveLength(10);

    // 5. Verify feriado guardias have the inflated amount (300004 * 12h = 3,600,048)
    const feriadoGuardias = guardias.filter((g) => g.tipoDia === 'feriado');
    expect(feriadoGuardias).toHaveLength(2);
    for (const g of feriadoGuardias) {
      expect(g.amount).toBe(3600048); // 12h * 300004
      expect(g.rate).toBe(300004);
    }

    // 6. Fix the institution rate (feriado: 300004 -> 30000) - validate first
    const fixedValidation = store.validateInstitutionDraft({
      name: 'PS San Alberto',
      color: '#FF0000',
      rates: {
        diurna: { semana: 30000, finde: 35000, feriado: 30000 }, // FIXED
        nocturna: { semana: 35000, finde: 40000, feriado: 42000 },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });
    expect(fixedValidation.rateWarning).toBeNull(); // No longer exceeds 5x

    await store.saveInstitution(
      {
        name: 'PS San Alberto',
        color: '#FF0000',
        rates: {
          diurna: { semana: 30000, finde: 35000, feriado: 30000 }, // FIXED
          nocturna: { semana: 35000, finde: 40000, feriado: 42000 },
        },
        times: {
          diurna: { start: '07:00', end: '19:00' },
          nocturna: { start: '19:00', end: '07:00' },
        },
        diaPago: 5,
      },
      inst.id,
    );

    // 7. Preview recalculation (opt-in, no transaction needed for preview)
    const previewResult = await store.recalculateGuardiasWithCurrentRates({
      institutionId: inst.id,
      period: '2025-04',
      previewOnly: true,
    });

    // 8. Verify preview shows corrections for feriado guardias
    expect(previewResult.preview.length).toBeGreaterThan(0);
    expect(previewResult.applied).toBeUndefined(); // Not applied in preview mode

    const feriadoPreviews = previewResult.preview.filter((p) => p.tipoDia === 'feriado');
    expect(feriadoPreviews).toHaveLength(2);
    for (const p of feriadoPreviews) {
      expect(p.oldAmount).toBe(3600048); // Old inflated amount
      expect(p.newAmount).toBe(360000); // New correct amount (12h * 30000)
      expect(p.oldRate).toBe(300004);
      expect(p.newRate).toBe(30000);
    }

    // 9. Verify manual amounts are preserved (feature requirement)
    // Create a manual guardia
    const manualGuardia = await store.saveGuardia(inst.id, {
      date: '2025-04-15',
      start: '07:00',
      end: '19:00',
      amount: 500000, // Manual amount
    });
    expect(manualGuardia.amountIsManual).toBe(true);
    expect(manualGuardia.amount).toBe(500000);

    // Preview again - manual should not appear in preview (amountIsManual = true)
    const previewResult2 = await store.recalculateGuardiasWithCurrentRates({
      institutionId: inst.id,
      period: '2025-04',
      previewOnly: true,
    });

    const manualPreview = previewResult2.preview.find((p) => p.guardiaId === manualGuardia.id);
    expect(manualPreview).toBeUndefined(); // Manual amounts are not recalculated
  });

  it('validates feature 1: institution rate save confirms when >= 5x', async () => {
    // Pre-confirmation validation
    const validation = store.validateInstitutionDraft({
      name: 'Test Inst',
      color: '#0000FF',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 }, // 6x
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });
    expect(validation.rateWarning).toBeDefined();
    expect(validation.rateWarning!.key).toBe('diurna.feriado');
    expect(validation.rateWarning!.ratio).toBe(6);

    // Actual save (returns Institution, contract preserved)
    await store.saveInstitution({
      name: 'Test Inst',
      color: '#0000FF',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 },
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });
  });

  it('validates feature 2: batch confirms when resolved rate >= 5x week rate', async () => {
    const inst = await store.saveInstitution({
      name: 'Test Inst 2',
      color: '#00FF00',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 }, // 6x
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });

    // Pre-confirmation validation for batch
    const batchValidation = await store.validateGuardiasBatch({
      institutionId: inst.id,
      dates: ['2025-04-02'], // feriado
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    expect(batchValidation.batchRateWarnings.length).toBe(1);
    const warning = batchValidation.batchRateWarnings[0]!;
    expect(warning.tipoDia).toBe('feriado');
    expect(warning.ratio).toBe(6);

    // Actual save (returns Guardia[], contract preserved)
    await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: ['2025-04-02'],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });
  });

  it('validates feature 3: warning chip appears in month summaries', async () => {
    const inst = await store.saveInstitution({
      name: 'Test Inst 3',
      color: '#FFFF00',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 }, // 6x
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });

    await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: ['2025-04-02'], // feriado
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    const state = store.getSnapshot();
    const { computeResumen } = await import('../src/resumen/resumenModel');
    const resumen = computeResumen({
      scope: { kind: 'month', period: '2025-04' },
      guardias: state.guardias,
      batches: state.batches,
      institutions: state.institutions,
      today: '2025-04-15',
      locale: 'es-PY',
    });

    expect(resumen.monthRateWarnings.length).toBe(1);
    const warning = resumen.monthRateWarnings[0]!;
    expect(warning.institutionId).toBe(inst.id);
    expect(warning.maxRatio).toBe(6);
  });

  it('validates feature 4: recalculate tool is opt-in and never automatic', async () => {
    // 1. Create institution with high holiday rate (6x)
    const inst = await store.saveInstitution({
      name: 'Test Inst 4',
      color: '#FF00FF',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 },
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });

    // 2. Create batch with feriado date
    await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: ['2025-04-02'],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    // 3. Fix the institution rate (feriado: 60000 -> 30000)
    await store.saveInstitution(
      {
        name: 'Test Inst 4',
        color: '#FF00FF',
        rates: {
          diurna: { semana: 10000, finde: null, feriado: 30000 }, // FIXED
          nocturna: { semana: 12000, finde: null, feriado: null },
        },
        times: {
          diurna: { start: '07:00', end: '19:00' },
          nocturna: { start: '19:00', end: '07:00' },
        },
        diaPago: 5,
      },
      inst.id,
    );

    // 4. Preview only - should not apply (opt-in)
    const previewResult = await store.recalculateGuardiasWithCurrentRates({
      institutionId: inst.id,
      period: '2025-04',
      previewOnly: true,
    });

    // Preview shows changes but doesn't apply them
    expect(previewResult.preview.length).toBeGreaterThan(0);
    expect(previewResult.applied).toBeUndefined();

    // 5. Verify guardias unchanged after preview
    const stateBefore = store.getSnapshot();
    const guardiaBefore = stateBefore.guardias.find(
      (g) => g.institutionId === inst.id && g.date === '2025-04-02',
    );
    expect(guardiaBefore!.amount).toBe(720000); // Original amount: 12h * 60000

    // 6. Verify preview shows correct correction
    const feriadoPreview = previewResult.preview.find((p) => p.tipoDia === 'feriado');
    expect(feriadoPreview).toBeDefined();
    expect(feriadoPreview!.oldAmount).toBe(720000); // 12h * 60000
    expect(feriadoPreview!.newAmount).toBe(360000); // 12h * 30000
    expect(feriadoPreview!.oldRate).toBe(60000);
    expect(feriadoPreview!.newRate).toBe(30000);

    // Note: Actual apply (previewOnly: false) uses database transactions
    // which are tested in core package (rates.test.ts) and require
    // a real IndexedDB environment. The preview functionality is fully tested here.
  });

  it('validates feature 5: zero/absent baseline and 5x rule without false positive', async () => {
    // Test zero baseline - should not warn
    const zeroValidation = store.validateInstitutionDraft({
      name: 'Test Inst Zero',
      color: '#000000',
      rates: {
        diurna: { semana: 0, finde: 30000, feriado: 30000 },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });
    expect(zeroValidation.rateWarning).toBeNull();

    // Test baseline with other rates below 5x - should not warn
    const absentValidation = store.validateInstitutionDraft({
      name: 'Test Inst Absent',
      color: '#111111',
      rates: {
        diurna: { semana: 10000, finde: 30000, feriado: 30000 },
        nocturna: { semana: 10000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });
    expect(absentValidation.rateWarning).toBeNull();

    // Test extreme case: rates 10000/50000/50000 - max is 50000, base is 10000, ratio = 5
    // This should trigger warning (5x threshold)
    const extremeValidation = store.validateInstitutionDraft({
      name: 'Test Inst Extreme',
      color: '#222222',
      rates: {
        diurna: { semana: 10000, finde: 50000, feriado: 50000 },
        nocturna: { semana: 50000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });
    expect(extremeValidation.rateWarning).not.toBeNull();
    expect(extremeValidation.rateWarning!.ratio).toBe(5);
  });

  it('validates race condition: concurrent manual edit during recalculation is detected and aborts', async () => {
    // 1. Create institution with high holiday rate (6x)
    const inst = await store.saveInstitution({
      name: 'Race Test Inst',
      color: '#FF8800',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 }, // 6x
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });

    // 2. Create batch with feriado date
    const guardias = await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: ['2025-04-02'], // feriado
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    const guardia = guardias[0]!;
    expect(guardia.amount).toBe(720000); // 12h * 60000

    // 3. Fix the institution rate (feriado: 60000 -> 30000)
    await store.saveInstitution(
      {
        name: 'Race Test Inst',
        color: '#FF8800',
        rates: {
          diurna: { semana: 10000, finde: null, feriado: 30000 }, // FIXED
          nocturna: { semana: 12000, finde: null, feriado: null },
        },
        times: {
          diurna: { start: '07:00', end: '19:00' },
          nocturna: { start: '19:00', end: '07:00' },
        },
        diaPago: 5,
      },
      inst.id,
    );

    // 4. Preview recalculation (this generates previewChanges with old guardia state)
    const previewResult = await store.recalculateGuardiasWithCurrentRates({
      institutionId: inst.id,
      period: '2025-04',
      previewOnly: true,
    });

    expect(previewResult.preview.length).toBe(1);
    const preview = previewResult.preview[0]!;
    expect(preview.oldAmount).toBe(720000);
    expect(preview.newAmount).toBe(360000);
    expect(previewResult.previewSnapshot).toBeDefined();

    // 5. SIMULATE CONCURRENT EDIT: Advance clock and manually edit the guardia
    // between preview and apply - this updates the guardia in DB with manual amount
    // and updates updatedAt timestamp
    clock.advance(1000); // Advance time so updatedAt will differ
    const manualAmount = 777777;
    const manualGuardia = await store.saveGuardia(
      inst.id,
      {
        date: guardia.date,
        start: guardia.start,
        end: guardia.end,
        amount: manualAmount,
      },
      guardia.id,
    );

    expect(manualGuardia.amount).toBe(manualAmount);
    expect(manualGuardia.amountIsManual).toBe(true);
    expect(manualGuardia.updatedAt).not.toBe(guardia.updatedAt);

    // 6. Now try to apply recalculation - should fail with concurrentEdit error
    // because the guardia was modified after the preview was generated
    // Pass the previewSnapshot from the preview call
    await expect(
      store.recalculateGuardiasWithCurrentRates({
        institutionId: inst.id,
        period: '2025-04',
        previewOnly: false,
        previewSnapshot: previewResult.previewSnapshot,
      }),
    ).rejects.toThrow('error.recalculate.concurrentEdit');

    // 7. Verify the manual edit was preserved (no overwrite)
    const state = store.getSnapshot();
    const updatedGuardia = state.guardias.find((g) => g.id === guardia.id);
    expect(updatedGuardia!.amount).toBe(manualAmount);
    expect(updatedGuardia!.amountIsManual).toBe(true);
  });

  it('validates race condition: new guardia created after preview aborts recalculation', async () => {
    // 1. Create institution with high holiday rate (6x)
    const inst = await store.saveInstitution({
      name: 'New Guardia Race Inst',
      color: '#8800FF',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 }, // 6x
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });

    // 2. Create batch with feriado date (this is the guardia in the preview)
    const guardias = await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: ['2025-04-02'], // feriado
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    const guardia = guardias[0]!;
    expect(guardia.amount).toBe(720000); // 12h * 60000

    // 3. Fix the institution rate (feriado: 60000 -> 30000)
    await store.saveInstitution(
      {
        name: 'New Guardia Race Inst',
        color: '#8800FF',
        rates: {
          diurna: { semana: 10000, finde: null, feriado: 30000 }, // FIXED
          nocturna: { semana: 12000, finde: null, feriado: null },
        },
        times: {
          diurna: { start: '07:00', end: '19:00' },
          nocturna: { start: '19:00', end: '07:00' },
        },
        diaPago: 5,
      },
      inst.id,
    );

    // 4. Preview recalculation - only the original guardia should be in preview
    const previewResult = await store.recalculateGuardiasWithCurrentRates({
      institutionId: inst.id,
      period: '2025-04',
      previewOnly: true,
    });

    expect(previewResult.preview.length).toBe(1);
    expect(previewResult.previewSnapshot).toBeDefined();
    expect(previewResult.previewSnapshot!.guardiaIds).toHaveLength(1);
    expect(previewResult.previewSnapshot!.guardiaIds[0]).toBe(guardia.id);

    // 5. SIMULATE CONCURRENT CREATION: Create a NEW guardia AFTER preview
    // Per PARECER: "abortando alterações divergentes" - any concurrent change should abort
    clock.advance(1000);
    const newGuardia = await store.saveGuardia(inst.id, {
      date: '2025-04-03', // Another feriado
      start: '07:00',
      end: '19:00',
      amount: 720000,
    });

    expect(newGuardia.id).not.toBe(guardia.id);

    // 6. Apply recalculation - should FAIL with concurrentEdit error
    // because the set of guardias has changed (new guardia created)
    await expect(
      store.recalculateGuardiasWithCurrentRates({
        institutionId: inst.id,
        period: '2025-04',
        previewOnly: false,
        previewSnapshot: previewResult.previewSnapshot,
      }),
    ).rejects.toThrow('error.recalculate.concurrentEdit');

    // 7. Verify NO changes applied (rollback)
    const state = store.getSnapshot();
    const originalGuardia = state.guardias.find((g) => g.id === guardia.id);
    expect(originalGuardia!.amount).toBe(720000); // Original amount preserved
    const newGuardiaAfter = state.guardias.find((g) => g.id === newGuardia.id);
    expect(newGuardiaAfter!.amount).toBe(720000); // New guardia also unchanged
  });

  it('validates race condition: concurrent cobro creation blocks recalculation', async () => {
    // 1. Create institution
    const inst = await store.saveInstitution({
      name: 'Cobro Race Inst',
      color: '#00FF88',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 },
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });

    // 2. Create batch
    const guardias = await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: ['2025-04-02'],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    // 3. Fix rate
    await store.saveInstitution(
      {
        name: 'Cobro Race Inst',
        color: '#00FF88',
        rates: {
          diurna: { semana: 10000, finde: null, feriado: 30000 },
          nocturna: { semana: 12000, finde: null, feriado: null },
        },
        times: {
          diurna: { start: '07:00', end: '19:00' },
          nocturna: { start: '19:00', end: '07:00' },
        },
        diaPago: 5,
      },
      inst.id,
    );

    // 4. Preview
    const previewResult = await store.recalculateGuardiasWithCurrentRates({
      institutionId: inst.id,
      period: '2025-04',
      previewOnly: true,
    });

    expect(previewResult.preview.length).toBe(1);
    expect(previewResult.previewSnapshot).toBeDefined();

    // 5. SIMULATE CONCURRENT COBRO CREATION
    clock.advance(1000);
    await store.markBatchPaid(inst.id, '2025-04', {
      paidOn: '2025-05-05',
      amountReceived: 1000000,
    });

    // 6. Apply should fail with cobroExists error
    await expect(
      store.recalculateGuardiasWithCurrentRates({
        institutionId: inst.id,
        period: '2025-04',
        previewOnly: false,
        previewSnapshot: previewResult.previewSnapshot,
      }),
    ).rejects.toThrow('error.recalculate.cobroExists');

    // 7. Verify guardia unchanged (rollback)
    const state = store.getSnapshot();
    const guardiaAfter = state.guardias.find((g) => g.id === guardias[0]!.id);
    expect(guardiaAfter!.amount).toBe(720000); // Original amount preserved
  });

  it('validates race condition: concurrent guardia deletion aborts recalculation', async () => {
    // 1. Create institution with high holiday rate (6x)
    const inst = await store.saveInstitution({
      name: 'Delete Race Inst',
      color: '#FF0088',
      rates: {
        diurna: { semana: 10000, finde: null, feriado: 60000 },
        nocturna: { semana: 12000, finde: null, feriado: null },
      },
      times: {
        diurna: { start: '07:00', end: '19:00' },
        nocturna: { start: '19:00', end: '07:00' },
      },
      diaPago: 5,
    });

    // 2. Create batch with two guardias
    const guardias = await store.saveGuardiasBatch({
      institutionId: inst.id,
      dates: ['2025-04-02', '2025-04-03'], // Two feriados
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
    });

    expect(guardias).toHaveLength(2);
    const guardia1 = guardias[0]!;
    const guardia2 = guardias[1]!;

    // 3. Fix the institution rate
    await store.saveInstitution(
      {
        name: 'Delete Race Inst',
        color: '#FF0088',
        rates: {
          diurna: { semana: 10000, finde: null, feriado: 30000 },
          nocturna: { semana: 12000, finde: null, feriado: null },
        },
        times: {
          diurna: { start: '07:00', end: '19:00' },
          nocturna: { start: '19:00', end: '07:00' },
        },
        diaPago: 5,
      },
      inst.id,
    );

    // 4. Preview recalculation - both guardias in preview
    const previewResult = await store.recalculateGuardiasWithCurrentRates({
      institutionId: inst.id,
      period: '2025-04',
      previewOnly: true,
    });

    expect(previewResult.preview.length).toBe(2);
    expect(previewResult.previewSnapshot!.guardiaIds).toHaveLength(2);

    // 5. SIMULATE CONCURRENT DELETION: Delete one guardia AFTER preview
    clock.advance(1000);
    await store.removeGuardia(guardia2.id);

    // 6. Apply should fail with concurrentEdit error (set changed)
    await expect(
      store.recalculateGuardiasWithCurrentRates({
        institutionId: inst.id,
        period: '2025-04',
        previewOnly: false,
        previewSnapshot: previewResult.previewSnapshot,
      }),
    ).rejects.toThrow('error.recalculate.concurrentEdit');

    // 7. Verify NO changes applied (rollback)
    const state = store.getSnapshot();
    const guardia1After = state.guardias.find((g) => g.id === guardia1.id);
    expect(guardia1After!.amount).toBe(720000); // Original amount preserved
    // guardia2 is deleted
    expect(state.guardias.find((g) => g.id === guardia2.id)).toBeUndefined();
  });
});
