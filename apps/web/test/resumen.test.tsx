import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, sumAmounts, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { type AuthController, type AuthUser } from '../src/data/auth';
import { SunStore } from '../src/data/store';
import { ResumenStatisticsCard } from '../src/resumen/ResumenStatisticsCard';
import { availableYears, computeResumen } from '../src/resumen/resumenModel';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function createStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-resumen-test-${++seq}`);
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

async function seedResumenData(store: SunStore) {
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

  const mig = await store.saveInstitution({
    name: 'Migone',
    color: '#D6336C',
    rates: {
      diurna: { semana: 80_000, finde: 110_000, feriado: null },
      nocturna: { semana: 90_000, finde: 120_000, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 20,
  });

  // Oct: IPS (paid -> 900k)
  await store.saveGuardia(ips.id, { date: '2026-10-13', start: '07:00', end: '19:00' });
  await store.markBatchPaid(ips.id, '2026-10', { paidOn: '2026-11-10' });

  // Nov: IPS (unpaid -> 900k) + Migone (paid -> 1.080k)
  await store.saveGuardia(ips.id, { date: '2026-11-10', start: '07:00', end: '19:00' });
  await store.saveGuardia(mig.id, { date: '2026-11-12', start: '19:00', end: '07:00' });
  await store.markBatchPaid(mig.id, '2026-11', { paidOn: '2026-11-28' });

  // Dec: IPS future projected holiday 24h (1.320k + 1.440k = 2.760k)
  await store.save24hGuardia(ips.id, '2026-12-08', 'diurna');

  return { ips, mig };
}

describe('resumenModel (F1-5)', () => {
  it('reconciles totals, collected/pending, 12 monthly rays, institutions and day types with guardias', async () => {
    const { store } = createStore();
    await seedResumenData(store);
    const snap = store.getSnapshot();

    expect(availableYears(snap.guardias, snap.today)).toEqual(['2026']);

    const res = computeResumen({
      scope: { kind: 'year', year: '2026' },
      guardias: snap.guardias,
      batches: snap.batches,
      institutions: snap.institutions,
      today: snap.today,
      locale: snap.t.locale,
    });

    // Guardias sum: 900k + 900k + 1.080k + 2.760k = 5.640.000
    expect(res.guardiasCount).toBe(5);
    expect(res.hoursWorked).toBe(60);
    expect(res.generated).toBe(5_640_000);
    expect(res.collected).toBe(1_980_000);
    expect(res.pending).toBe(3_660_000);
    expect(res.collected + res.pending).toBe(res.generated);

    // Day vs night: 3 diurnas (36h), 2 nocturnas (24h) -> 60%
    expect(res.dayHours).toBe(36);
    expect(res.nightHours).toBe(24);
    expect(res.dayPct).toBe(60);

    // 12 radial rays
    expect(res.rays).toHaveLength(12);
    const oct = res.rays[9]!;
    const nov = res.rays[10]!;
    const dec = res.rays[11]!;
    expect(oct.total).toBe(900_000);
    expect(oct.pendingHeight).toBe(0);
    expect(nov.total).toBe(1_980_000);
    expect(nov.pendingHeight).toBeGreaterThan(0);
    expect(dec.isProjected).toBe(true);
    expect(dec.height).toBe(74); // max month in 2026

    // Breakdown totals reconcile exactly
    expect(sumAmounts(res.byInstitution.map((i) => i.amount))).toBe(res.generated);
    expect(res.byInstitution[0]!.name).toBe('IPS Ingavi');
    expect(sumAmounts(res.byDayType.map((d) => d.amount))).toBe(res.generated);
  });
});

describe('ResumenScreen rendering (F1-5)', () => {
  it('renders Sol del año, KPIs, institution breakdown and legend matching AResumen', async () => {
    const { store } = createStore();
    await seedResumenData(store);

    const html = renderToStaticMarkup(
      <SunApp initialRoute="resumen" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(html).toContain('Tu 2026');
    expect(html).toContain('Generaste en el año');
    expect(html).toContain('₲\u00a05.640.000');
    expect(html).toContain('₲\u00a01.980.000 cobrados');
    expect(html).toContain('₲\u00a03.660.000 por cobrar');
    expect(html).toContain('60% de día');
    expect(html).toContain('POR INSTITUCIÓN');
    expect(html).toContain('aria-label="ESTADÍSTICAS"');
    expect(html.indexOf('POR INSTITUCIÓN')).toBeLessThan(html.indexOf('ESTADÍSTICAS'));
    expect(html).toContain('IPS Ingavi');
    expect(html).toContain('Migone');
    expect(html).toContain('cobrado');
    expect(html).toContain('por cobrar');
    expect(html).toContain('previsto');
  });
});

describe('V11-4 Resumen statistics card', () => {
  it('keeps the global empty state without a statistics card', async () => {
    const { store } = createStore();
    await store.refresh();
    const html = renderToStaticMarkup(
      <SunApp initialRoute="resumen" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(html).not.toContain('sol-res-stats');
  });

  it('shows month, year and all-time metrics from the selected snapshot in both layouts', async () => {
    const { store } = createStore();
    const { mig } = await seedResumenData(store);
    await store.saveGuardia(mig.id, { date: '2025-11-06', start: '19:00', end: '07:00' });
    const { guardias, batches, institutions, today, t } = store.getSnapshot();
    const cases = [
      {
        scope: { kind: 'month', period: '2026-12' },
        desktop: false,
        percent: '50%',
        holidays: '2',
        top: 'IPS Ingavi',
      },
      {
        scope: { kind: 'year', year: '2026' },
        desktop: true,
        percent: '40%',
        holidays: '2',
        top: 'IPS Ingavi',
      },
      { scope: { kind: 'all' }, desktop: false, percent: '50%', holidays: '2', top: 'IPS Ingavi' },
    ] as const;
    for (const { scope, desktop, percent, holidays, top } of cases) {
      const snap = computeResumen({
        scope,
        guardias,
        batches,
        institutions,
        today,
        locale: t.locale,
      });
      const html = renderToStaticMarkup(
        <ResumenStatisticsCard t={t} snap={snap} desktop={desktop} />,
      );
      expect(html).toContain('aria-label="ESTADÍSTICAS"');
      expect(html).toContain('>' + percent + '</dd>');
      expect(html).toContain('>' + holidays + '</dd>');
      expect(html).toContain('>' + top + '</dd>');
      expect(html.includes('sol-res-stats-desktop')).toBe(desktop);
    }
  });

  it('keeps neutral values for an empty period and distinguishes a day-only month', async () => {
    const { store } = createStore();
    await seedResumenData(store);
    const { guardias, batches, institutions, today, t } = store.getSnapshot();
    const base = { guardias, batches, institutions, today, locale: t.locale };
    const empty = computeResumen({ ...base, scope: { kind: 'month', period: '2026-01' } });
    const emptyHtml = renderToStaticMarkup(<ResumenStatisticsCard t={t} snap={empty} />);
    expect(emptyHtml.match(/Sin datos/g)).toHaveLength(3);
    expect(emptyHtml).toContain('>0%</dd>');
    expect(emptyHtml).toContain('>0</dd>');
    expect(emptyHtml).toContain('>—</dd>');
    const day = computeResumen({ ...base, scope: { kind: 'month', period: '2026-10' } });
    const dayHtml = renderToStaticMarkup(<ResumenStatisticsCard t={t} snap={day} />);
    expect(dayHtml).toContain('Sin nocturnas');
    expect(dayHtml).toContain('Sin feriados');
  });
});
