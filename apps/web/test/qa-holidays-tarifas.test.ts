import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  createRecord,
  DEFAULT_TIMES,
  systemClock,
  type CountryCode,
  type ValidatedCalendar,
} from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';

function putHoliday(
  db: SunDatabase,
  overrides: Partial<{
    countryCode: CountryCode;
    date: string;
    name: string;
    kind: 'fixed' | 'movable' | 'decree';
    deletedAt: string | null;
    previousDate: string | null;
  }> = {},
) {
  const row = createRecord(
    {
      countryCode: overrides.countryCode ?? ('PY' as CountryCode),
      date: overrides.date ?? '2021-01-01',
      name: overrides.name ?? 'Feriado de teste',
      kind: overrides.kind ?? 'fixed',
      previousDate: overrides.previousDate ?? null,
    },
    systemClock,
  );
  return db.holidays.put(overrides.deletedAt ? { ...row, deletedAt: overrides.deletedAt } : row);
}

function makeCalendar(year: number, entries: ValidatedCalendar['entries']): ValidatedCalendar {
  const now = '2026-12-01T00:00:00.000Z';
  return {
    id: `calendar-${year}`,
    userId: 'local',
    version: `v-${year}`,
    year,
    country: 'PY',
    entries,
    isComplete: true,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

let seq = 0;

async function createStore(dbName: string) {
  const db = new SunDatabase(`${dbName}-${++seq}`);
  const store = new SunStore({ db, nowDate: () => new Date('2026-12-02T12:00:00Z') });
  await store.refresh();
  const institution = await store.saveInstitution({
    name: 'Example',
    color: '#000000',
    diaPago: 5,
    times: DEFAULT_TIMES,
    rates: {
      diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
      nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
    },
  });
  return { db, store, institution };
}

async function putHistorical(
  db: SunDatabase,
  institutionId: string,
  date: string,
  fields: { tipoDia: 'semana' | 'finde' | 'feriado'; rate: number; holidayName: string | null },
) {
  const record = createRecord({
    institutionId,
    date,
    start: '07:00',
    end: '19:00',
    jornada: 'diurna' as const,
    tipoDia: fields.tipoDia as 'semana' | 'finde' | 'feriado',
    holidayName: fields.holidayName,
    hours: 12,
    rate: fields.rate,
    suggestedAmount: fields.rate * 12,
    amount: fields.rate * 12,
    amountIsManual: false,
    note: 'historical',
  });
  await db.guardias.put(record);
  return record;
}

describe('Exclusão de feriado pelo calendário do dispositivo', () => {
  it('exclui uma data e preserva as demais do mesmo ano', async () => {
    const { db, store, institution } = await createStore('qa-hol-del');
    try {
      await store.setValidatedCalendar(
        makeCalendar(2021, [
          { date: '2021-01-01', name: 'Año Nuevo', kind: 'fixed' },
          { date: '2021-12-25', name: 'Navidad', kind: 'fixed' },
        ]),
      );

      const removed = await store.saveGuardia(institution.id, {
        date: '2021-12-08',
        start: '07:00',
        end: '19:00',
      });
      const kept = await store.saveGuardia(institution.id, {
        date: '2021-12-25',
        start: '07:00',
        end: '19:00',
      });

      expect(removed).toMatchObject({
        tipoDia: 'semana',
        holidayName: null,
        rate: 50_000,
        amount: 600_000,
      });
      expect(kept).toMatchObject({
        tipoDia: 'feriado',
        holidayName: 'Navidad',
        rate: 80_000,
        amount: 960_000,
      });
    } finally {
      await db.delete();
    }
  });

  it('guardia já gravada mantém valor e tarifa quando o feriado é excluído depois', async () => {
    const { db, store, institution } = await createStore('qa-hol-del-history');
    try {
      const before = await store.saveGuardia(institution.id, {
        date: '2021-12-08',
        start: '07:00',
        end: '19:00',
      });
      expect(before).toMatchObject({
        tipoDia: 'feriado',
        holidayName: 'Virgen de Caacupé',
        amount: 960_000,
      });

      await store.setValidatedCalendar(
        makeCalendar(2021, [{ date: '2021-12-25', name: 'Navidad', kind: 'fixed' }]),
      );
      await store.refresh();

      const stored = await db.guardias.get(before.id);
      expect(stored).toMatchObject({
        tipoDia: 'feriado',
        holidayName: 'Virgen de Caacupé',
        rate: 80_000,
        suggestedAmount: 960_000,
        amount: 960_000,
      });

      const batch = store.getSnapshot().batches.find((b) => b.key === `${institution.id}|2021-12`);
      expect(batch?.total).toBe(960_000);
    } finally {
      await db.delete();
    }
  });

  it('cobrança de lote com data cujo feriado foi excluído depois segue o valor gravado', async () => {
    const { db, store, institution } = await createStore('qa-hol-del-pay');
    try {
      const historical = await putHistorical(db, institution.id, '2021-12-08', {
        tipoDia: 'feriado',
        rate: 80_000,
        holidayName: 'Virgen de Caacupé',
      });
      await store.setValidatedCalendar(
        makeCalendar(2021, [{ date: '2021-12-25', name: 'Navidad', kind: 'fixed' }]),
      );
      await store.refresh();

      const payment = await store.markBatchPaid(institution.id, '2021-12', {
        paidOn: '2022-01-05',
      });
      expect(await db.cobros.count()).toBe(1);
      expect(payment.period).toBe('2021-12');
      expect(await db.guardias.get(historical.id)).toEqual(historical);
    } finally {
      await db.delete();
    }
  });
});

describe('Transferência de feriado pela tabela sincronizada', () => {
  it('transferência incompleta bloqueia a data e nenhuma tarifa é sugerida', async () => {
    const { db, store, institution } = await createStore('qa-hol-move-incomplete');
    try {
      await putHoliday(db, {
        date: '2021-06-14',
        name: 'Paz del Chaco (trasladado)',
        kind: 'decree',
        previousDate: '2021-06-12',
      });
      await store.refresh();

      expect(await store.checkTariffBlocked('2021-06-12', institution.id)).toMatchObject({
        isBlocked: true,
        suggestedTipoDia: 'bloqueado',
        fallbackTipoDia: 'finde',
      });
      await expect(
        store.saveGuardia(institution.id, { date: '2021-06-12', start: '07:00', end: '19:00' }),
      ).rejects.toThrow('Tarifa bloqueada');

      const moved = await store.saveGuardia(institution.id, {
        date: '2021-06-14',
        start: '07:00',
        end: '19:00',
      });
      expect(moved).toMatchObject({
        tipoDia: 'feriado',
        holidayName: 'Paz del Chaco (trasladado)',
      });
      expect(await db.guardias.count()).toBe(1);
    } finally {
      await db.delete();
    }
  });

  it('mover guardia para data incerta é rejeitado sem alterar a guardia', async () => {
    const { db, store, institution } = await createStore('qa-hol-move-guardia');
    try {
      await putHoliday(db, {
        date: '2021-06-14',
        name: 'Paz del Chaco (trasladado)',
        kind: 'decree',
        previousDate: '2021-06-12',
      });
      await store.refresh();
      const guardia = await store.saveGuardia(institution.id, {
        date: '2021-01-05',
        start: '07:00',
        end: '19:00',
      });

      await expect(store.moveGuardia(guardia.id, '2021-06-12')).rejects.toThrow('Tarifa bloqueada');
      expect(await db.guardias.get(guardia.id)).toEqual(guardia);
    } finally {
      await db.delete();
    }
  });

  it('calendário validado resolve a data e reclassifica a tarifa na criação e na mudança', async () => {
    const { db, store, institution } = await createStore('qa-hol-move-calendar');
    try {
      await putHoliday(db, {
        date: '2021-06-14',
        name: 'Paz del Chaco (trasladado)',
        kind: 'decree',
        previousDate: '2021-06-12',
      });
      await store.refresh();
      await store.setValidatedCalendar(
        makeCalendar(2021, [
          { date: '2021-06-14', name: 'Paz del Chaco (trasladado)', kind: 'decree' },
        ]),
      );

      expect(await store.checkTariffBlocked('2021-06-12', institution.id)).toBeNull();
      const created = await store.saveGuardia(institution.id, {
        date: '2021-06-12',
        start: '07:00',
        end: '19:00',
      });
      expect(created).toMatchObject({ tipoDia: 'finde', holidayName: null, amount: 696_000 });

      const guardia = await store.saveGuardia(institution.id, {
        date: '2021-01-05',
        start: '07:00',
        end: '19:00',
      });
      const { after } = await store.moveGuardia(guardia.id, '2021-06-14');
      expect(after).toMatchObject({
        date: '2021-06-14',
        tipoDia: 'feriado',
        holidayName: 'Paz del Chaco (trasladado)',
      });
    } finally {
      await db.delete();
    }
  });
});

describe('Criação avulsa e em lote de feriados', () => {
  it('lote grava todas as datas com a tarifa de cada uma', async () => {
    const { db, store, institution } = await createStore('qa-hol-batch');
    try {
      const saved = await store.saveGuardiasBatch({
        institutionId: institution.id,
        dates: ['2021-12-08', '2021-12-25'],
        blockMode: 'diurna',
        start: '07:00',
        end: '19:00',
      });

      expect(saved.map((g) => [g.date, g.tipoDia, g.holidayName, g.amount])).toEqual([
        ['2021-12-08', 'feriado', 'Virgen de Caacupé', 960_000],
        ['2021-12-25', 'feriado', 'Navidad', 960_000],
      ]);
      expect(await db.guardias.count()).toBe(2);
    } finally {
      await db.delete();
    }
  });

  it('lote atômico: data bloqueada impede a gravação das demais', async () => {
    const { db, store, institution } = await createStore('qa-hol-batch-blocked');
    try {
      await putHoliday(db, {
        date: '2021-06-14',
        name: 'Paz del Chaco (trasladado)',
        kind: 'decree',
        previousDate: '2021-06-12',
      });
      await store.refresh();
      const outbox = await db.outbox.count();

      await expect(
        store.saveGuardiasBatch({
          institutionId: institution.id,
          dates: ['2021-01-05', '2021-06-12'],
          blockMode: 'diurna',
          start: '07:00',
          end: '19:00',
        }),
      ).rejects.toThrow('Tarifa bloqueada');
      expect(await db.guardias.count()).toBe(0);
      expect(await db.outbox.count()).toBe(outbox);
    } finally {
      await db.delete();
    }
  });

  it('avulsa e em lote produzem a mesma tarifa para a mesma data', async () => {
    const { db, store, institution } = await createStore('qa-hol-batch-vs-single');
    try {
      const single = await store.saveGuardia(institution.id, {
        date: '2021-05-14',
        start: '07:00',
        end: '19:00',
      });
      await store.removeGuardia(single.id);
      const [batched] = await store.saveGuardiasBatch({
        institutionId: institution.id,
        dates: ['2021-05-14'],
        blockMode: 'diurna',
        start: '07:00',
        end: '19:00',
      });

      expect(batched).toMatchObject({
        tipoDia: single.tipoDia,
        holidayName: single.holidayName,
        rate: single.rate,
        suggestedAmount: single.suggestedAmount,
        amount: single.amount,
      });
    } finally {
      await db.delete();
    }
  });

  it('lote 24h em feriado gera as duas guardias com as tarifas do feriado', async () => {
    const { db, store, institution } = await createStore('qa-hol-batch-24h');
    try {
      const saved = await store.saveGuardiasBatch({
        institutionId: institution.id,
        dates: ['2021-12-08'],
        blockMode: '24h',
        start: '07:00',
        end: '19:00',
      });

      expect(saved.map((g) => [g.jornada, g.tipoDia, g.amount])).toEqual([
        ['diurna', 'feriado', 960_000],
        ['nocturna', 'feriado', 1_080_000],
      ]);
    } finally {
      await db.delete();
    }
  });
});

describe('Linha do estoque com exclusão lógica (contrato V5 — tombstones)', () => {
  it('ano com um feriado excluído mantém os demais defaults na UI, preview e recalc', async () => {
    const { db, store, institution } = await createStore('qa-hol-tombstone-keeps-defaults');
    try {
      await putHoliday(db, {
        date: '2021-12-08',
        name: 'Virgen de Caacupé',
        deletedAt: '2026-12-01T00:00:00.000Z',
      });
      await store.refresh();

      // UI/display: o ano continua mostrando os demais feriados oficiais.
      expect(store.getSnapshot().ratingContext.holidays('2021-12-25')).toBe('Navidad');
      expect(store.getSnapshot().ratingContext.holidays('2021-05-14')).toBe(
        'Independencia Nacional',
      );
      // A data excluída some do ano, mas não apaga o resto.
      expect(store.getSnapshot().ratingContext.holidays('2021-12-08')).toBeNull();

      // Criação/preview: data intacta mantém tarifa de feriado.
      const kept = await store.saveGuardia(institution.id, {
        date: '2021-12-25',
        start: '07:00',
        end: '19:00',
      });
      expect(kept).toMatchObject({ tipoDia: 'feriado', holidayName: 'Navidad', amount: 960_000 });

      // Batch warnings: preview de lote ainda reconhece o feriado built-in preservado.
      const warnings = await store.validateGuardiasBatch({
        institutionId: institution.id,
        dates: ['2021-12-25'],
        blockMode: 'diurna',
        start: '07:00',
        end: '19:00',
      });
      expect(warnings.batchRateWarnings).toEqual([]);

      // A data excluída não bloqueia o restante do ano.
      expect(await store.checkTariffBlocked('2021-12-08', institution.id)).toBeNull();

      // Recalc: recálculo com tarifas atuais mantém a data como feriado (não rebaixa para semana).
      const recalc = await store.recalculateGuardiasWithCurrentRates({
        institutionId: institution.id,
        period: '2021-12',
      });
      expect(recalc.preview).toEqual([]);
      const applied = await store.recalculateGuardiasWithCurrentRates({
        institutionId: institution.id,
        period: '2021-12',
        previewOnly: false,
      });
      expect(applied.applied).toBe(0);
      const after = await db.guardias.get(kept.id);
      expect(after).toMatchObject({ tipoDia: 'feriado', holidayName: 'Navidad', amount: 960_000 });
    } finally {
      await db.delete();
    }
  });

  it('transferência confirmada resolve: origem deixa de bloquear e vira finde, destino mantém feriado', async () => {
    const { db, store, institution } = await createStore('qa-hol-tombstone-gap');
    try {
      await putHoliday(db, {
        date: '2021-06-12',
        name: 'Paz del Chaco',
        deletedAt: '2026-12-01T00:00:00.000Z',
        previousDate: '2021-06-14',
      });
      await putHoliday(db, {
        date: '2021-06-14',
        name: 'Paz del Chaco (trasladado)',
        kind: 'decree',
        previousDate: '2021-06-12',
      });
      await store.refresh();

      expect(await store.checkTariffBlocked('2021-06-12', institution.id)).toBeNull();
      const origin = await store.saveGuardia(institution.id, {
        date: '2021-06-12',
        start: '07:00',
        end: '19:00',
      });
      const target = await store.saveGuardia(institution.id, {
        date: '2021-06-14',
        start: '07:00',
        end: '19:00',
      });

      expect(origin).toMatchObject({
        date: '2021-06-12',
        tipoDia: 'finde',
        holidayName: null,
        amount: 696_000,
      });
      expect(target).toMatchObject({
        date: '2021-06-14',
        tipoDia: 'feriado',
        holidayName: 'Paz del Chaco (trasladado)',
        amount: 960_000,
      });
      expect(await db.guardias.count()).toBe(2);
    } finally {
      await db.delete();
    }
  });

  it('criação e cobrança concordam; guardia histórica é preservada na cobrança', async () => {
    const { db, store, institution } = await createStore('qa-hol-tombstone-pay');
    try {
      const historical = await putHistorical(db, institution.id, '2021-06-12', {
        tipoDia: 'feriado',
        rate: 80_000,
        holidayName: 'Paz del Chaco',
      });
      await putHoliday(db, {
        date: '2021-06-12',
        name: 'Paz del Chaco',
        deletedAt: '2026-12-01T00:00:00.000Z',
        previousDate: '2021-06-14',
      });
      await putHoliday(db, {
        date: '2021-06-14',
        name: 'Paz del Chaco (trasladado)',
        kind: 'decree',
        previousDate: '2021-06-12',
      });
      await store.refresh();

      // Criação nova em 2021-06-12 não é mais bloqueada (transferência confirmada)
      const created = await store.saveGuardia(institution.id, {
        date: '2021-06-12',
        start: '19:00',
        end: '07:00',
      });
      expect(created).toMatchObject({ tipoDia: 'finde', holidayName: null });

      // Cobrança do lote aceita e preserva a guardia histórica gravada
      const payment = await store.markBatchPaid(institution.id, '2021-06', {
        paidOn: '2021-07-05',
      });
      expect(payment.period).toBe('2021-06');
      expect(await db.cobros.count()).toBe(1);
      expect(await db.guardias.get(historical.id)).toEqual(historical);
    } finally {
      await db.delete();
    }
  });
});
