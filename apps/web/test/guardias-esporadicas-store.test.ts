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

  it('edição parcial de legado null com cobertura exige tipo sem alterar registro ou outbox', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    const created = await store.saveGuardia(a.id, {
      date: '2026-12-09',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dr. Legado',
      institucionOriginalId: b.id,
    });
    await store.db.guardias.put({ ...created, tipo: null });
    await store.refresh();
    const before = await store.repo.get('guardias', created.id);
    const outboxBefore = await store.db.outbox.toArray();

    await expect(
      store.saveGuardia(
        a.id,
        { date: '2026-12-09', start: '07:00', end: '19:00', note: 'Somente nota' },
        created.id,
      ),
    ).rejects.toThrow('error.guardia.tipoInvalid');

    const after = await store.repo.get('guardias', created.id);
    expect(after).toEqual(before);
    expect(after).toMatchObject({
      tipo: null,
      coberturaDe: 'Dr. Legado',
      institucionOriginalId: b.id,
      rate: 80_000,
      amount: 960_000,
      note: created.note,
    });
    expect(await store.db.outbox.toArray()).toEqual(outboxBefore);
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

  it.each([undefined, null] as const)(
    'criação com tipo %s grava o valor canônico regular',
    async (tipo) => {
      const store = makeStore();
      await store.refresh();
      const { a } = await twoInstitutions(store);
      const created = await store.saveGuardia(a.id, {
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        tipo,
      });
      expect(created.tipo).toBe('regular');
    },
  );

  it('criação rejeita tipo inválido em vez de canonicalizá-lo', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    await expect(
      store.saveGuardia(a.id, {
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        tipo: 'invalido' as never,
      }),
    ).rejects.toThrow('error.guardia.tipoInvalid');
  });

  it('edição que muda somente o tipo para regular limpa os extras e usa a tarifa da instituição alvo', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    const created = await store.saveGuardia(a.id, {
      date: '2026-12-09',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dr. Javier',
      institucionOriginalId: b.id,
    });
    const edited = await store.saveGuardia(
      a.id,
      { date: '2026-12-09', start: '07:00', end: '19:00', tipo: 'regular' },
      created.id,
    );
    expect(edited).toMatchObject({
      tipo: 'regular',
      coberturaDe: null,
      institucionOriginalId: null,
      rate: 50_000,
      amount: 600_000,
    });
  });

  it('criação valida coberturaDe depois de normalizar os espaços', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    const coberturaDe = 'D'.repeat(120);
    const created = await store.saveGuardia(a.id, {
      date: '2026-12-08',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: `  ${coberturaDe}  `,
    });
    expect(created.coberturaDe).toBe(coberturaDe);
  });

  it('edição com amount negativo falha como ValidationException sem persistir', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    const created = await store.saveGuardia(a.id, {
      date: '2026-12-08',
      start: '07:00',
      end: '19:00',
    });
    await expect(
      store.saveGuardia(
        a.id,
        { date: '2026-12-08', start: '07:00', end: '19:00', amount: -1 },
        created.id,
      ),
    ).rejects.toThrow(ValidationException);
    expect((await store.repo.get('guardias', created.id))?.amount).toBe(created.amount);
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

  it('lote normaliza coberturaDe com espaços', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    const guardias = await store.saveGuardiasBatch({
      ...draftBase,
      institutionId: a.id,
      tipo: 'cobertura',
      coberturaDe: '  Dra. Ana  ',
    });
    expect(guardias[0]?.coberturaDe).toBe('Dra. Ana');
  });

  it('lote sem tipo grava o valor canônico regular', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    const guardias = await store.saveGuardiasBatch({ ...draftBase, institutionId: a.id });
    expect(guardias[0]?.tipo).toBe('regular');
  });

  it('prévia do lote usa as tarifas da instituição original para os avisos', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    await store.saveInstitution(
      {
        name: b.name,
        color: b.color,
        rates: {
          diurna: { semana: 10_000, finde: 60_000, feriado: 60_000 },
          nocturna: { semana: 60_000, finde: 60_000, feriado: 60_000 },
        },
        times: b.times,
        diaPago: b.diaPago,
      },
      b.id,
    );
    const result = await store.validateGuardiasBatch({
      ...draftBase,
      dates: ['2026-12-09'],
      institutionId: a.id,
      tipo: 'cobertura',
      coberturaDe: 'Dr. Javier',
      institucionOriginalId: b.id,
      holidayOverride: 'feriado',
    });
    expect(result.batchRateWarnings).toEqual([
      { tipoDia: 'feriado', count: 1, rate: 60_000, baseRate: 10_000, ratio: 6 },
    ]);
  });

  it('prévia do lote aplica as mesmas validações dos campos esporádicos da gravação', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    await expect(
      store.validateGuardiasBatch({ ...draftBase, institutionId: a.id, tipo: 'cobertura' }),
    ).rejects.toThrow('error.guardia.coberturaDeRequired');
    await expect(
      store.validateGuardiasBatch({
        ...draftBase,
        institutionId: a.id,
        tipo: 'cobertura',
        coberturaDe: 'Dr. Javier',
        institucionOriginalId: b.id + 'inexistente',
      }),
    ).rejects.toThrow('error.guardia.institucionOriginalInvalid');
  });
});

describe('moveGuardia / save24hGuardia: campos esporádicos preservados', () => {
  it('mover cobertura re-precifica pela instituição original', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    const created = await store.saveGuardia(a.id, {
      date: '2026-12-09',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dr. Javier',
      institucionOriginalId: b.id,
    });
    const { after } = await store.moveGuardia(created.id, '2026-12-10');
    expect(after.tipo).toBe('cobertura');
    expect(after.institucionOriginalId).toBe(b.id);
    expect(after.rate).toBe(80_000);
    expect(after.amount).toBe(960_000);
  });

  it('save24hGuardia propaga tipo/coberturaDe/original e usa tarifa da original', async () => {
    const store = makeStore();
    await store.refresh();
    const { a, b } = await twoInstitutions(store);
    const [g1, g2] = await store.save24hGuardia(a.id, '2026-12-09', 'diurna', {
      tipo: 'cobertura',
      coberturaDe: ' Dr. Javier ',
      institucionOriginalId: b.id,
    });
    for (const g of [g1, g2]) {
      expect(g.tipo).toBe('cobertura');
      expect(g.coberturaDe).toBe('Dr. Javier');
      expect(g.institucionOriginalId).toBe(b.id);
      expect(g.institutionId).toBe(a.id);
    }
    expect(g1.rate).toBe(80_000);
    expect(g2.rate).toBe(90_000);
  });

  it('save24hGuardia cobertura sem nome é rejeitada', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    await expect(
      store.save24hGuardia(a.id, '2026-12-09', 'diurna', { tipo: 'cobertura' }),
    ).rejects.toThrow('error.guardia.coberturaDeRequired');
  });

  it('save24hGuardia sem tipo grava o valor canônico regular nos dois turnos', async () => {
    const store = makeStore();
    await store.refresh();
    const { a } = await twoInstitutions(store);
    const guardias = await store.save24hGuardia(a.id, '2026-12-09');
    expect(guardias.map((guardia) => guardia.tipo)).toEqual(['regular', 'regular']);
  });
});
