// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { RecalculacaoScreen } from '../src/screens/RecalculacaoScreen';

afterEach(() => cleanup());

const times = {
  diurna: { start: '07:00', end: '19:00' },
  nocturna: { start: '19:00', end: '07:00' },
};

async function setup() {
  const db = new SunDatabase(`recal-${crypto.randomUUID()}`);
  const clock = { now: () => '2026-12-03T19:23:00.000Z' };
  const store = new SunStore({ db, clock, nowDate: () => new Date(clock.now()) });
  await store.refresh();
  return { db, store };
}

it('works out the preview on opening and applies it (ref 56)', async () => {
  const { db, store } = await setup();
  const rates = (semana: number) => ({
    diurna: { semana, finde: null, feriado: null },
    nocturna: { semana: 12000, finde: null, feriado: null },
  });
  const inst = await store.saveInstitution({
    name: 'Sanatorio Prueba',
    color: '#FF7A1A',
    rates: rates(10000),
    times,
    diaPago: 5,
  });
  await store.saveGuardiasBatch({
    institutionId: inst.id,
    dates: ['2026-12-01'],
    blockMode: 'diurna',
    start: '07:00',
    end: '19:00',
  });
  await store.saveInstitution(
    { name: 'Sanatorio Prueba', color: '#FF7A1A', rates: rates(20000), times, diaPago: 5 },
    inst.id,
  );
  const navigate = vi.fn();
  render(
    <SunProvider store={store}>
      <RecalculacaoScreen institutionId={inst.id} period="2026-12" onNavigate={navigate} />
    </SunProvider>,
  );

  expect(screen.getByRole('heading', { name: 'Recalcular' })).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'CAMBIOS' })).toBeInTheDocument();
  expect(screen.getByText('Diciembre 2026 · 1 guardias cambian')).toBeInTheDocument();
  expect(screen.getByText('CON TARIFAS ACTUALES')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Aplicar recálculo' }));
  expect(await screen.findByText(/Recálculo aplicado a 1 guardias/)).toBeInTheDocument();
  const saved = store.getSnapshot().guardias.find((g) => g.institutionId === inst.id);
  expect(saved?.amount).toBe(12 * 20000);
  cleanup();
  await db.delete();
});

it('shows the empty state when nothing changes and goes back to Finanzas', async () => {
  const { db, store } = await setup();
  const inst = await store.saveInstitution({
    name: 'Sin cambios',
    color: '#FF7A1A',
    rates: {
      diurna: { semana: 10000, finde: null, feriado: null },
      nocturna: { semana: 12000, finde: null, feriado: null },
    },
    times,
    diaPago: 5,
  });
  const navigate = vi.fn();
  render(
    <SunProvider store={store}>
      <RecalculacaoScreen institutionId={inst.id} period="2026-12" onNavigate={navigate} />
    </SunProvider>,
  );

  expect(await screen.findByText('Ninguna guardia necesita recálculo.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Aplicar recálculo' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Volver a Finanzas' }));
  expect(navigate).toHaveBeenCalledWith('finanzas');
  cleanup();
  await db.delete();
});
