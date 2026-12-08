import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore, ValidationException } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  const t = Date.parse(start);
  return { now: () => new Date(t).toISOString() };
}

function makeStore() {
  const db = new SunDatabase(`sun-esporadicas-test-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, clock: fakeClock('2026-12-02T12:00:00Z') });
}

const RATES_A = {
  diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
  nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
};
const RATES_B = {
  diurna: { semana: 80_000, finde: 88_000, feriado: 100_000 },
  nocturna: { semana: 90_000, finde: 98_000, feriado: 110_000 },
};

async function twoInstitutions(store: SunStore) {
  const a = await store.saveInstitution({
    name: 'IPS A',
    color: '#0F9D8A',
    rates: RATES_A,
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  const b = await store.saveInstitution({
    name: 'IPS B',
    color: '#123456',
    rates: RATES_B,
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  return { a, b };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('saveGuardia: coberturas precificadas pela instituição original', () => {
  it('cobertura registrada em A usa tarifas de B mas pertence ao lote de A', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    const g = await store.saveGuardia(a.id, {
      date: '2026-12-09',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: ' Dr. Javier ',
      institucionOriginalId: b.id,
    });
    expect(g.institutionId).toBe(a.id);
    expect(g.institucionOriginalId).toBe(b.id);
    expect(g.coberturaDe).toBe('Dr. Javier');
    expect(g.rate).toBe(80_000);
    expect(g.amount).toBe(960_000);
  });

  it('esporádica com instituição original também usa a tabela dela', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    const g = await store.saveGuardia(a.id, {
      date: '2026-12-09',
      start: '07:00',
      end: '19:00',
      tipo: 'esporadica',
      institucionOriginalId: b.id,
    });
    expect(g.rate).toBe(80_000);
  });

  it('instituição original desconhecida é rejeitada', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    await expect(
      store.saveGuardia(a.id, {
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        tipo: 'cobertura',
        coberturaDe: 'Dr. X',
        institucionOriginalId: 'inexistente',
      }),
    ).rejects.toThrow(ValidationException);
  });

  it('cobertura sem coberturaDe é rejeitada', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    await expect(
      store.saveGuardia(a.id, {
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        tipo: 'cobertura',
      }),
    ).rejects.toThrow('error.guardia.coberturaDeRequired');
  });

  it('edição sem reenviar tipo mantém campos e re-precifica pela original', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    const created = await store.saveGuardia(a.id, {
      date: '2026-12-08',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dr. Javier',
      institucionOriginalId: b.id,
    });
    const edited = await store.saveGuardia(
      a.id,
      { date: '2026-12-09', start: '07:00', end: '19:00' },
      created.id,
    );
    expect(edited.tipo).toBe('cobertura');
    expect(edited.coberturaDe).toBe('Dr. Javier');
    expect(edited.institucionOriginalId).toBe(b.id);
    expect(edited.rate).toBe(80_000);
    expect(edited.amount).toBe(960_000);
  });

  it('edição pode trocar o nome coberto', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    const created = await store.saveGuardia(a.id, {
      date: '2026-12-08',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dr. Javier',
    });
    const edited = await store.saveGuardia(
      a.id,
      { date: '2026-12-08', start: '07:00', end: '19:00', coberturaDe: 'Dra. Ana' },
      created.id,
    );
    expect(edited.coberturaDe).toBe('Dra. Ana');
    expect(edited.tipo).toBe('cobertura');
  });
});

describe('saveGuardiasBatch: validação dos campos esporádicos', () => {
  const draftBase = {
    dates: ['2026-12-09'],
    blockMode: 'diurna' as const,
    start: '07:00',
    end: '19:00',
  };

  it('lote cobertura sem coberturaDe é rejeitado', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    await expect(
      store.saveGuardiasBatch({ ...draftBase, institutionId: a.id, tipo: 'cobertura' }),
    ).rejects.toThrow('error.guardia.coberturaDeRequired');
  });

  it('lote com instituição original desconhecida é rejeitado', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    await expect(
      store.saveGuardiasBatch({
        ...draftBase,
        institutionId: a.id,
        tipo: 'cobertura',
        coberturaDe: 'Dr. X',
        institucionOriginalId: 'inexistente',
      }),
    ).rejects.toThrow('error.guardia.institucionOriginalInvalid');
  });

  it('lote cobertura válido usa tarifas da original e pertence à instituição alvo', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    const guardias = await store.saveGuardiasBatch({
      ...draftBase,
      institutionId: a.id,
      tipo: 'cobertura',
      coberturaDe: 'Dr. X',
      institucionOriginalId: b.id,
    });
    expect(guardias).toHaveLength(1);
    const g = guardias[0];
    if (!g) throw new Error('batch returned no guardia');
    expect(g.institutionId).toBe(a.id);
    expect(g.rate).toBe(80_000);
    expect(g.tipo).toBe('cobertura');
  });
});
