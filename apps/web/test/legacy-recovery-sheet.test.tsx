// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { LegacyRecovery } from '../src/components/LegacyRecovery';

const { readLegacyBackups } = vi.hoisted(() => ({ readLegacyBackups: vi.fn() }));

vi.mock('../src/data/legacyRecovery', () => ({ readLegacyBackups }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const backupJson = JSON.stringify({
  profile: { displayName: 'Ana' },
  institutions: [{ name: 'Hospital Central' }],
  guardias: [{}, {}],
  cobros: [],
});

it('lists the old copy, reviews it and imports it (refs 57 and 57b)', async () => {
  readLegacyBackups.mockResolvedValue([{ source: 'indexeddb', json: backupJson }]);
  const db = new SunDatabase(`legacy-sheet-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  const importSpy = vi.spyOn(store, 'importBackupJson').mockResolvedValue(undefined as never);
  const onClose = vi.fn();
  render(
    <SunProvider store={store}>
      <LegacyRecovery onClose={onClose} />
    </SunProvider>,
  );

  expect(
    await screen.findByRole('heading', { name: 'Datos de una versión anterior' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Descargar copia completa' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Revisar esta copia/ }));

  expect(screen.getByText(/1 instituciones · 2 guardias · 0 cobros/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Confirmar importación/ }));
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(importSpy).toHaveBeenCalledWith(backupJson);
  cleanup();
  await db.delete();
});

it('closes with "Más tarde" without importing', async () => {
  readLegacyBackups.mockResolvedValue([{ source: 'indexeddb', json: backupJson }]);
  const db = new SunDatabase(`legacy-sheet-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  const importSpy = vi.spyOn(store, 'importBackupJson');
  const onClose = vi.fn();
  render(
    <SunProvider store={store}>
      <LegacyRecovery onClose={onClose} />
    </SunProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Más tarde' }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(importSpy).not.toHaveBeenCalled();
  cleanup();
  await db.delete();
});
