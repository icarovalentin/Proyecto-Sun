import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, holidayLookup, type Clock } from '@sun/core';
import { LockedError, SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { type AuthController, type AuthUser } from '../src/data/auth';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { buildInforme } from '../src/pdf/informeModel';
import {
  availablePeriods,
  batchBreakdown,
  defaultFinancePeriod,
  groupGuardiasByWeek,
  overdueSummary,
  periodGuardiaStats,
  shortDayLower,
  shortWeekday2,
  summarizeFinancePeriod,
  visibleBatchesForPeriod,
} from '../src/finanzas/finanzasModel';
import { LoteScreen } from '../src/screens/LoteScreen';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function createStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-finanzas-test-${++seq}`);
  dbs.push(db);
  return {
    db,
    store: new SunStore({
      db,
      clock: fakeClock(nowIso),
      nowDate: () => new Date(nowIso),
    }),
  };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

// Authenticated user for mandatory account mode
const authUser: AuthUser = {
  id: 'test-user',
  email: 'test@example.com',
  name: 'Test User',
  signupOnboarding: true,
};

// Create a fake auth controller for tests
function createFakeAuthController(user: AuthUser | null): AuthController {
  return {
    configured: true,
    client: null,
    getUser: async () => user,
    subscribe(listener) {
      listener(user, 'INITIAL_SESSION');
      return () => {};
    },
    watchCallbacks: () => () => {},
    isRecovering: () => false,
    updatePassword: async () => ({ ok: true }),
    cancelRecovery: async () => ({ ok: true }),
    signInWithGoogle: async () => ({ ok: true }),
    signUpWithEmail: async () => ({ ok: true }),
    signInWithEmail: async () => ({ ok: true }),
    resetPassword: async () => ({ ok: true }),
    resendConfirmation: async () => ({ ok: true }),
    signOut: async () => ({ ok: true }),
    deleteAccount: async () => ({ ok: true }),
  };
}

async function seedSampleData(store: SunStore) {
  await store.refresh();

  const ips = await store.saveInstitution({
    name: 'IPS Ingavi',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 75_000, finde: 110_000, feriado: 110_000 },
      nocturna: { semana: 90_000, finde: 120_000, feriado: 120_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });

  const cli = await store.saveInstitution({
    name: 'H. de Clínicas',
    color: '#2F6FED',
    rates: {
      diurna: { semana: 80_000, finde: 110_000, feriado: 110_000 },
      nocturna: { semana: 85_000, finde: 120_000, feriado: 120_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 25,
  });

  const mig = await store.saveInstitution({
    name: 'Sanatorio Migone',
    color: '#D6336C',
    rates: {
      diurna: { semana: 80_000, finde: 110_000, feriado: null },
      nocturna: { semana: 90_000, finde: 120_000, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 20,
  });

  // Oct overdue batch (diaPago 25 -> due 2026-11-25 -> 7 days late on 2026-12-02)
  await store.saveGuardia(cli.id, { date: '2026-10-10', start: '07:00', end: '19:00' });

  // Nov open + paid batches
  const gNov = await store.saveGuardia(ips.id, {
    date: '2026-11-03',
    start: '07:00',
    end: '19:00',
  });
  await store.saveGuardia(ips.id, { date: '2026-11-12', start: '19:00', end: '07:00' });
  await store.saveGuardia(mig.id, { date: '2026-11-18', start: '19:00', end: '07:00' });
  await store.markBatchPaid(mig.id, '2026-11', { paidOn: '2026-11-28' });

  // Dec shifts (weeks 1–5 DIC and 6–12 DIC + Caacupé holiday)
  await store.saveGuardia(ips.id, { date: '2026-12-01', start: '07:00', end: '19:00' });
  await store.saveGuardia(mig.id, { date: '2026-12-03', start: '19:00', end: '07:00' });
  await store.save24hGuardia(cli.id, '2026-12-08', 'diurna');

  return { ips, cli, mig, gNov };
}

describe('finanzasModel (F1-4)', () => {
  it('computes periods, period KPIs, overdue inclusion, batch breakdown and week groups', async () => {
    const { store } = createStore();
    const { ips } = await seedSampleData(store);
    const snap = store.getSnapshot();

    expect(availablePeriods(snap.guardias, snap.batches, '2026-12')).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
    ]);
    expect(defaultFinancePeriod(snap.batches, '2026-12-02')).toBe('2026-12');

    const novKpi = summarizeFinancePeriod(snap.batches, '2026-11');
    // IPS Nov (900k + 1.080k = 1.980k) + Migone Nov paid (1.080k) = 3.060k total
    expect(novKpi.total).toBe(3_060_000);
    expect(novKpi.collected).toBe(1_080_000);
    expect(novKpi.pending).toBe(1_980_000);
    expect(novKpi.pct).toBe(35);

    const visibleNov = visibleBatchesForPeriod(snap.batches, '2026-11');
    // Includes Oct overdue batch + Nov open + Nov paid, ordered overdue -> pending -> cobrado
    expect(visibleNov.map((b) => `${b.period}:${b.status}`)).toEqual([
      '2026-10:atrasado',
      '2026-11:pendiente',
      '2026-11:cobrado',
    ]);

    const overdue = overdueSummary(snap.batches);
    expect(overdue.count).toBe(1);
    expect(overdue.maxDaysOverdue).toBe(7);
    expect(overdue.total).toBe(1_320_000);

    const ipsNovBatch = snap.batches.find((b) => b.key === `${ips.id}|2026-11`)!;
    const bd = batchBreakdown(ipsNovBatch);
    expect(bd.diurnaCount).toBe(1);
    expect(bd.nocturnaCount).toBe(1);
    expect(bd.diurnaAmount).toBe(900_000);
    expect(bd.nocturnaAmount).toBe(1_080_000);

    const decGuardias = snap.guardias.filter((g) => g.date.startsWith('2026-12'));
    const weeks = groupGuardiasByWeek(decGuardias, 'es-PY');
    expect(weeks.map((w) => w.label)).toEqual(['1 – 5 DIC', '6 – 12 DIC']);
    expect(weeks[0]!.guardias).toHaveLength(2);
    expect(weeks[1]!.guardias).toHaveLength(2);

    expect(shortWeekday2('2026-12-08', 'es-PY')).toBe('MA');
    expect(shortDayLower('2026-12-08', 'es-PY')).toBe('mar 8');
    expect(holidayLookup('PY')('2026-12-08')).toBe('Virgen de Caacupé');
  });
});

describe('Guardias do mês escolhido em Finanzas', () => {
  // Questão, 24/12: November showed 13 guardias instead of 11, because the overdue batch of an
  // earlier month, still listed so it never hides, was counted too.
  it('conta só os lotes do mês; o lote vencido de outro mês continua na lista, fora da conta', async () => {
    const { store } = createStore();
    await seedSampleData(store);
    const snap = store.getSnapshot();
    const nov = snap.batches.filter((b) => b.period === '2026-11');
    const stats = periodGuardiaStats(snap.batches, '2026-11');
    expect(stats.count).toBe(nov.reduce((acc, b) => acc + b.count, 0));
    expect(stats.hours).toBe(nov.reduce((acc, b) => acc + b.hours, 0));
    expect(
      visibleBatchesForPeriod(snap.batches, '2026-11').some((b) => b.period === '2026-10'),
    ).toBe(true);
    const all = periodGuardiaStats(snap.batches, 'all');
    expect(all.count).toBe(snap.batches.reduce((acc, b) => acc + b.count, 0));
  });

  it('guardia no último dia do mês e noturna que entra no mês seguinte contam pela data de início', async () => {
    const { store } = createStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Hospital Ficticio',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: 110_000, feriado: 110_000 },
        nocturna: { semana: 90_000, finde: 120_000, feriado: 120_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-11-30', start: '07:00', end: '19:00' });
    await store.saveGuardia(inst.id, { date: '2026-11-30', start: '19:00', end: '07:00' });
    await store.saveGuardia(inst.id, { date: '2026-12-01', start: '07:00', end: '19:00' });
    const snap = store.getSnapshot();
    expect(periodGuardiaStats(snap.batches, '2026-11').count).toBe(2);
    expect(periodGuardiaStats(snap.batches, '2026-12').count).toBe(1);
  });
});

describe('Finanzas, Guardias and Lote Solsticio screens (F1-4)', () => {
  it('renders Finanzas lens (AFinanzas) with KPI donut, overdue alert and batches', async () => {
    const { store } = createStore();
    await seedSampleData(store);

    const html = renderToStaticMarkup(
      <SunApp initialRoute="finanzas" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(html).toContain('Guardias &amp; Finanzas');
    expect(html).toContain('GENERADO');
    expect(html).toContain('Lotes por institución');
    expect(html).toContain('1 lote vencido hace 7 días');
    expect(html).toContain('Reclamar');
    expect(html).toContain('Marcar cobrado');
    expect(html).toContain('H. de Clínicas');
  });

  it('surfaces billing alerts from other months in Finanzas and Resumen', async () => {
    const { store } = createStore('2026-12-10T12:00:00Z');
    const { ips } = await seedSampleData(store);
    const outsideWindow = await store.saveInstitution({
      name: 'Clínica Ficticia',
      color: ips.color,
      rates: ips.rates,
      times: DEFAULT_TIMES,
      diaPago: 18,
    });
    await store.saveGuardia(outsideWindow.id, {
      date: '2026-11-18',
      start: '07:00',
      end: '19:00',
    });
    const auth = createFakeAuthController(authUser);
    const finance = renderToStaticMarkup(
      <SunApp initialRoute="finanzas" store={store} auth={auth} />,
    );
    expect(finance).toContain('1 lote vence hoy');
    expect(finance).toContain('1 lote vencido hace 15 días');
    expect(finance.indexOf('1 lote vencido')).toBeLessThan(finance.indexOf('1 lote vence hoy'));
    const summary = renderToStaticMarkup(
      <SunApp initialRoute="resumen" store={store} auth={auth} />,
    );
    expect(summary).toContain('1 lote vencido hace 15 días');
    expect(summary).toContain('+ 1 lote por vencer');
    expect(summary).not.toContain('1 lote vence hoy');
  });

  it('renders Guardias lens (AGuardias) grouped by week with holiday and status labels', async () => {
    const { store } = createStore();
    await seedSampleData(store);

    const html = renderToStaticMarkup(
      <SunApp initialRoute="guardias" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(html).toContain('Todas');
    expect(html).toContain('1 – 5 DIC');
    expect(html).toContain('6 – 12 DIC');
    // holiday date number is painted with the sol accent (Solsticio AGuardias)
    expect(html).toContain('font-size:20px;font-weight:800;color:var(--sol-ink)');
    expect(html).toContain('Hecha');
    expect(html).toContain('Agendada');
  });

  it('labels coverage shifts and keeps regular shifts without a badge', async () => {
    const { store, db } = createStore();
    const { ips } = await seedSampleData(store);
    await store.saveGuardia(ips.id, {
      date: '2026-12-15',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
    });
    const legacy = await store.saveGuardia(ips.id, {
      date: '2026-12-16',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dr. Legado',
    });
    await db.guardias.update(legacy.id, { tipo: null });
    await store.refresh();
    const html = renderToStaticMarkup(
      <SunApp initialRoute="guardias" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(html.match(/class="sol-fin-coverage-badge"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Cobertura"');
    expect(html).toMatch(/aria-label="[^"]*Cobertura[^"]*día hábil[^"]*Agendada"/);
    expect(html).toContain('title="IPS Ingavi"');
    expect(html).toContain('Solo habituales: sin esporádicas ni coberturas');
    expect(html).toContain('2 coberturas');
    expect(html).toContain('habituales');
    expect(html).toContain('class="sol-visually-hidden"');
  });

  it('locks shift editing when a batch is marked paid in Lote and unlocks on unmark (R12)', async () => {
    const { store } = createStore();
    const { ips, gNov } = await seedSampleData(store);
    const key = `${ips.id}|2026-11`;

    const beforeHtml = renderToStaticMarkup(
      <SunProvider store={store}>
        <LoteScreen batchKey={key} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(beforeHtml).toContain('GUARDIAS DEL LOTE');
    expect(beforeHtml).toContain('Marcar cobrado');
    expect(beforeHtml).not.toContain('Lote cerrado');

    const cobro = await store.markBatchPaid(ips.id, '2026-11', { paidOn: '2026-12-02' });

    await expect(
      store.saveGuardia(
        ips.id,
        { date: gNov.date, start: gNov.start, end: gNov.end, note: 'edited' },
        gNov.id,
      ),
    ).rejects.toBeInstanceOf(LockedError);

    const paidHtml = renderToStaticMarkup(
      <SunProvider store={store}>
        <LoteScreen batchKey={key} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(paidHtml).toContain('Lote cerrado. Para editar una guardia, primero desmarcá el cobro.');
    expect(paidHtml).toContain('Desmarcar cobro');
    expect(paidHtml).toMatch(
      /background:var\(--ok-bg\);color:var\(--ok-ink\)[^>]*>(<svg[^]*?<\/svg>)?Cobrado</,
    );

    await store.unmarkBatchPaid(cobro);
    const saved = await store.saveGuardia(
      ips.id,
      { date: gNov.date, start: gNov.start, end: gNov.end, note: 'unlocked edit' },
      gNov.id,
    );
    expect(saved.note).toBe('unlocked edit');
  });

  it('includes per-guardia bonificación in batches, finance KPI and monthly PDF model', async () => {
    const { store } = createStore();
    await store.refresh();
    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardiasBatch({
      institutionId: ips.id,
      dates: ['2026-12-01', '2026-12-08'],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      bonificacion: 50_000,
    });
    const snap = store.getSnapshot();
    expect(snap.batches[0]?.total).toBe(1_660_000); // 650k + 1.010k

    const summary = summarizeFinancePeriod(snap.batches, '2026-12');
    expect(summary.total).toBe(1_660_000);
    expect(summary.pending).toBe(1_660_000);

    const informe = buildInforme({
      period: '2026-12',
      institution: ips,
      guardias: snap.guardias,
      batches: snap.batches,
      prefs: snap.prefs,
      displayName: null,
      today: '2026-12-02',
    });
    expect(informe.total).toBe(1_660_000);
    expect(informe.suggested).toBe(1_660_000);
  });
});
