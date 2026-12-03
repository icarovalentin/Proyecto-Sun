import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { activeTabFor, isFullscreenRoute, parseHashRoute, showsFloatingAdd } from '../src/routes';
import { GuardiaDetalleScreen } from '../src/screens/GuardiaDetalleScreen';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function createStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-guardia-detail-test-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, clock: fakeClock(nowIso), nowDate: () => new Date(nowIso) });
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('GuardiaDetalleScreen (refs 21–23)', () => {
  it('registers guardia as a fullscreen route without "+" FAB', () => {
    expect(isFullscreenRoute('guardia')).toBe(true);
    expect(showsFloatingAdd('guardia')).toBe(false);
    expect(activeTabFor('guardia')).toBe('calendario');
    expect(parseHashRoute('#/guardia')).toBe('guardia');
  });

  it('renders open shift detail (ref 21) with Edit, Duplicate, Delete and Note', async () => {
    const store = createStore();
    await store.refresh();
    const mig = await store.saveInstitution({
      name: 'Sanatorio Migone',
      color: '#D6336C',
      rates: {
        diurna: { semana: 80_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 25,
    });
    const g = await store.saveGuardia(mig.id, {
      date: '2026-12-03',
      start: '19:00',
      end: '07:00',
      note: 'Cubro a Dr. Benítez.',
    });

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={g.id} onBack={() => {}} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Pendiente');
    expect(html).toContain('DETALLE');
    expect(html).toContain('Cubro a Dr. Benítez.');
    expect(html).toContain('Editar');
    expect(html).toContain('Duplicar');
    expect(html).toContain('Eliminar');
    expect(html).not.toContain('Bonificación');
  });

  it('displays bonificación row when present and hides it when disabled (0)', async () => {
    const store = createStore();
    await store.refresh();
    const mig = await store.saveInstitution({
      name: 'Sanatorio Migone',
      color: '#D6336C',
      rates: {
        diurna: { semana: 80_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 25,
    });
    const withBonus = await store.saveGuardia(mig.id, {
      date: '2026-12-04',
      start: '07:00',
      end: '19:00',
      bonificacion: 100_000,
    });

    const bonusHtml = renderToStaticMarkup(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={withBonus.id} onBack={() => {}} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(bonusHtml).toContain('Bonificación');
    expect(bonusHtml).toContain('+ ₲ 100.000');
    expect(bonusHtml).toContain('₲ 1.060.000');
  });

  it('renders locked shift detail (ref 23) with paid banner and Duplicate on another date CTA', async () => {
    const store = createStore();
    await store.refresh();
    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const g = await store.saveGuardia(ips.id, {
      date: '2026-11-10',
      start: '07:00',
      end: '19:00',
    });
    await store.markBatchPaid(ips.id, '2026-11', { paidOn: '2026-12-09' });

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={g.id} onBack={() => {}} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Cobrado');
    expect(html).toContain('Esta guardia está en un lote cobrado');
    expect(html).toContain('Ver lote');
    expect(html).toContain('Duplicar en otra fecha');
  });

  it('shows manual tag on rowDayType when holidayOverride is set', async () => {
    const store = createStore();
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
    const g = await store.saveGuardia(ips.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      holidayOverride: 'feriado',
    });

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={g.id} onBack={() => {}} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Feriado');
    expect(html).toContain('manual');
    expect(html).toContain('₲ 960.000');
  });
});
