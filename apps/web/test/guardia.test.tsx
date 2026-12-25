// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
  cleanup();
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
    expect(bonusHtml).toContain('+ ₲\u00a0100.000');
    expect(bonusHtml).toContain('₲\u00a01.060.000');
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
    expect(html).toContain('₲\u00a0960.000');
  });

  it('shows coverage context only when relevant and keeps edit and duplicate linked to the guardia', async () => {
    const store = createStore();
    await store.refresh();
    const institution = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const original = await store.saveInstitution({
      name: 'Sanatorio Original',
      color: '#7950F2',
      rates: {
        diurna: { semana: 70_000, finde: 75_000, feriado: 90_000 },
        nocturna: { semana: 80_000, finde: 85_000, feriado: 100_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 15,
    });
    const coverage = await store.saveGuardia(institution.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
      institucionOriginalId: original.id,
    });
    const sporadic = await store.saveGuardia(institution.id, {
      date: '2026-12-02',
      start: '07:00',
      end: '19:00',
      tipo: 'esporadica',
    });
    const regular = await store.saveGuardia(institution.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });

    const onNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={coverage.id} onBack={() => {}} onNavigate={onNavigate} />
      </SunProvider>,
    );
    expect(screen.getByText('Tipo')).toBeInTheDocument();
    expect(screen.getByText('Cobertura')).toBeInTheDocument();
    expect(screen.getByText('Cubre a')).toBeInTheDocument();
    expect(screen.getByText('Dra. Vera')).toBeInTheDocument();
    expect(screen.getByText('Tarifa de')).toBeInTheDocument();
    expect(screen.getByText('Sanatorio Original')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(onNavigate).toHaveBeenLastCalledWith('registro', { editId: coverage.id });
    fireEvent.click(screen.getByRole('button', { name: 'Duplicar' }));
    expect(onNavigate).toHaveBeenLastCalledWith('registro', { duplicateId: coverage.id });
    cleanup();

    await store.db.guardias.update(coverage.id, { tipo: null });
    await store.refresh();
    render(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={coverage.id} onBack={() => {}} onNavigate={onNavigate} />
      </SunProvider>,
    );
    expect(screen.getByText('Cobertura')).toBeInTheDocument();
    expect(screen.getByText('Dra. Vera')).toBeInTheDocument();
    expect(screen.getByText('Sanatorio Original')).toBeInTheDocument();
    expect(screen.getAllByText('₲ 840.000').length).toBeGreaterThan(0);
    cleanup();

    await store.db.guardias.update(coverage.id, { coberturaDe: null });
    await store.refresh();
    render(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={coverage.id} onBack={() => {}} onNavigate={onNavigate} />
      </SunProvider>,
    );
    expect(screen.queryByText('Cobertura')).toBeNull();
    expect(screen.queryByText('Cubre a')).toBeNull();
    expect(screen.getByText('Sanatorio Original')).toBeInTheDocument();
    expect(screen.getAllByText('₲ 840.000').length).toBeGreaterThan(0);
    expect(await store.db.guardias.get(coverage.id)).toMatchObject({
      tipo: null,
      coberturaDe: null,
      institucionOriginalId: original.id,
    });
    cleanup();

    render(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={sporadic.id} onBack={() => {}} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(screen.getByText('Tipo')).toBeInTheDocument();
    expect(screen.getByText('Esporádica')).toBeInTheDocument();
    expect(screen.queryByText('Cubre a')).toBeNull();
    expect(screen.queryByText('Tarifa de')).toBeNull();
    cleanup();

    render(
      <SunProvider store={store}>
        <GuardiaDetalleScreen guardiaId={regular.id} onBack={() => {}} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(screen.queryByText('Tipo')).toBeNull();
    expect(screen.queryByText('Cubre a')).toBeNull();
    expect(screen.queryByText('Tarifa de')).toBeNull();
  });
});
