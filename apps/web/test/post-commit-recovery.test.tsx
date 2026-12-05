// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { SunApp } from '../src/App';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows saved warning until retry succeeds, without repeating the write', async () => {
  const db = new SunDatabase('postcommit-ui-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null });
  try {
    await store.refresh();
    const draft = {
      name: 'Fake institution',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    };
    await store.saveInstitution(draft);
    vi.spyOn(store, 'init').mockResolvedValue(store.getSnapshot());
    render(<SunApp store={store} initialRoute="perfil" />);
    const original = store.refresh.bind(store);
    const refresh = vi.spyOn(store, 'refresh');
    refresh.mockRejectedValueOnce(new Error('fake timeout'));
    const writes = vi.spyOn(store.repo, 'save');
    await act(async () => {
      await store.saveInstitution({ ...draft, name: 'Second fake' });
    });
    const dialog = await screen.findByRole('dialog', { name: 'Cambio guardado' });
    expect(dialog.textContent).toContain('no hace falta guardar de nuevo');
    expect(writes).toHaveBeenCalledTimes(1);
    refresh.mockRejectedValueOnce(new Error('still unavailable'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Actualizar pantalla' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Actualizar pantalla' })).toBeTruthy(),
    );
    expect(screen.getByRole('dialog', { name: 'Cambio guardado' })).toBeTruthy();
    refresh.mockImplementation(original);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Actualizar pantalla' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Cambio guardado' })).toBeNull(),
    );
    expect(writes).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().institutions.some((x) => x.name === 'Second fake')).toBe(true);
  } finally {
    cleanup();
    await db.delete();
  }
});
