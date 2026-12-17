// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { AjustesScreen } from '../src/screens/AjustesScreen';
import { FeriadosScreen } from '../src/screens/FeriadosScreen';
import { parseHashRoute } from '../src/routes';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('opens the holiday screen from settings, edits a holiday in the sheet and saves the list', async () => {
  const db = new SunDatabase(`feriados-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  const year = Number(store.getSnapshot().today.slice(0, 4));
  const navigate = vi.fn();
  const back = vi.fn();
  const { rerender } = render(
    <SunProvider store={store}>
      <AjustesScreen onNavigate={navigate} />
    </SunProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Feriados/ }));
  expect(navigate).toHaveBeenCalledWith('feriados');
  expect(parseHashRoute('#/feriados')).toBe('feriados');

  rerender(
    <SunProvider store={store}>
      <FeriadosScreen onBack={back} />
    </SunProvider>,
  );
  expect(screen.getByRole('heading', { name: 'Feriados' })).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: /Navidad/ }));
  expect(screen.getByRole('heading', { name: 'Editar feriado' })).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('NOMBRE'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
  expect(screen.getByText('Escribí un nombre.')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('NOMBRE'), { target: { value: 'Navidad en familia' } });
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
  expect(screen.queryByRole('heading', { name: 'Editar feriado' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Navidad en familia/ })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Guardar feriados' }));
  expect(await screen.findByText('Lista guardada en este dispositivo.')).toBeInTheDocument();
  await waitFor(async () => {
    const saved = await store.getCalendarForYear(year);
    expect(saved?.entries.some((entry) => entry.name === 'Navidad en familia')).toBe(true);
  });

  fireEvent.click(screen.getByRole('button', { name: /Volver/ }));
  expect(back).toHaveBeenCalledOnce();
  cleanup();
  await db.delete();
});
