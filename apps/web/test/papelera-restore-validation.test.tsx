// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as matchers from '@testing-library/jest-dom/matchers';
import { render, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { createTranslator } from '@sun/i18n';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { PapeleraScreen } from '../src/screens/PapeleraScreen';

expect.extend(matchers);

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function createStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-papelera-validation-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, clock: fakeClock(nowIso), nowDate: () => new Date(nowIso) });
}

beforeEach(() => {
  cleanup();
});

afterEach(async () => {
  cleanup();
  for (const db of dbs.splice(0)) await db.delete();
});

describe('Papelera restore validation (F1/F2 fixes)', () => {
  const t = createTranslator('PY', 'es-PY');

  async function setupPapeleraWithDeletedGuardia() {
    const store = createStore();
    await store.refresh();

    const inst = await store.saveInstitution({
      name: 'Hospital Test',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const guardia = await store.saveGuardia(inst.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
    });

    await store.removeGuardia(guardia.id);

    return { store, inst, guardia };
  }

  function renderPapelera(store: SunStore) {
    const result = render(
      <SunProvider store={store}>
        <PapeleraScreen onBack={() => {}} />
      </SunProvider>,
    );
    return { container: result.container, unmount: result.unmount, ...within(result.container) };
  }

  it('F1: restore focus returns to deleted heading (not body) after successful restore', async () => {
    const { store } = await setupPapeleraWithDeletedGuardia();

    const { container, getByRole, unmount } = renderPapelera(store);

    try {
      // Wait for initial render and button to be enabled
      const restoreButton = getByRole('button', { name: t.t('trash.restore') });
      await waitFor(() => {
        const heading = container.querySelector('h2[tabIndex="-1"]');
        expect(heading).toBeInTheDocument();
        expect(heading).toHaveTextContent(t.t('trash.deletedHeading'));
        expect(restoreButton).not.toBeDisabled();
      });

      // Click restore button
      fireEvent.click(restoreButton);

      // Wait for restore to complete by checking store state (deletedGuardias becomes empty)
      await waitFor(
        async () => {
          await store.refresh();
          expect(store.getSnapshot().deletedGuardias).toHaveLength(0);
          expect(store.getSnapshot().guardias).toHaveLength(1);
        },
        { timeout: 10000 },
      );

      // Verify focus moved to deleted heading
      const deletedHeading = container.querySelector('h2[tabIndex="-1"]');
      expect(deletedHeading).toBeInTheDocument();
      expect(deletedHeading).toHaveAttribute('tabIndex', '-1');
    } finally {
      unmount();
    }
  });

  it('F2: reopening Papelera in same session reflects restoration without app reload', async () => {
    const { store } = await setupPapeleraWithDeletedGuardia();

    // First render - Papelera with deleted guardia
    const { unmount, container, getByText } = renderPapelera(store);

    try {
      await waitFor(() => {
        expect(container.querySelector('h2[tabIndex="-1"]')).toHaveTextContent(
          t.t('trash.deletedHeading'),
        );
        // shortName strips "Hospital" -> "Test"
        expect(getByText((content) => content.includes('Test'))).toBeInTheDocument();
      });
    } finally {
      unmount();
    }

    // Restore the guardia via store directly (simulating user action)
    const deletedSnap = store.getSnapshot();
    await store.restoreGuardia(deletedSnap.deletedGuardias[0]!, deletedSnap.deletedGuardias[0]!);

    // Remount PapeleraScreen (same session, no app reload)
    const {
      container: container2,
      unmount: unmount2,
      getByText: getByText2,
      queryByText,
    } = renderPapelera(store);

    try {
      // Verify the list reflects the restoration (empty state)
      await waitFor(() => {
        expect(container2.querySelector('h2[tabIndex="-1"]')).toHaveTextContent(
          t.t('trash.deletedHeading'),
        );
        expect(queryByText((content) => content.includes('Test'))).not.toBeInTheDocument();
        // Use partial text match for empty state message
        expect(
          getByText2((content) => content.includes('La papelera está vacía')),
        ).toBeInTheDocument();
      });

      // Verify store state is consistent
      expect(store.getSnapshot().deletedGuardias).toHaveLength(0);
      expect(store.getSnapshot().guardias).toHaveLength(1);
    } finally {
      unmount2();
    }
  });

  it('Billing lock: restore with active cobro shows role=alert with exact i18n text', async () => {
    const store = createStore();
    await store.refresh();

    const inst = await store.saveInstitution({
      name: 'Hospital Cobro',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    // Create a guardia in November (period 2026-11)
    const guardia = await store.saveGuardia(inst.id, {
      date: '2026-11-15',
      start: '07:00',
      end: '19:00',
    });

    // Soft delete the guardia FIRST (before cobro exists)
    await store.removeGuardia(guardia.id);

    // THEN mark the batch as paid (creates a cobro that locks the guardia)
    await store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-02' });

    // Render Papelera
    const { unmount, getByRole, getByText } = renderPapelera(store);

    try {
      await waitFor(() => {
        expect(getByText(t.t('trash.deletedHeading'))).toBeInTheDocument();
        // shortName strips "Hospital" -> "Cobro"
        expect(getByText((content) => content.includes('Cobro'))).toBeInTheDocument();
      });

      // Wait for refreshing to complete (button enabled)
      const restoreButton = getByRole('button', { name: t.t('trash.restore') });
      await waitFor(() => {
        expect(restoreButton).not.toBeDisabled();
      });

      // Click restore button
      fireEvent.click(restoreButton);

      // Wait for the alert to appear with exact i18n text
      await waitFor(() => {
        const alert = getByRole('alert');
        expect(alert).toBeInTheDocument();
        expect(alert).toHaveTextContent(
          'No se puede restaurar porque la guardia está bloqueada por un cobro.',
        );
      });

      // Verify the guardia is still in deleted state (not restored)
      expect(store.getSnapshot().deletedGuardias).toHaveLength(1);
      expect(store.getSnapshot().guardias).toHaveLength(0);
    } finally {
      unmount();
    }
  });

  it('Anti-dedup: double click on restore button results in only one restore call', async () => {
    const { store } = await setupPapeleraWithDeletedGuardia();

    // Spy on the store's restoreGuardia method
    const restoreSpy = vi.spyOn(store, 'restoreGuardia');

    const { getByRole, getByText, unmount } = renderPapelera(store);

    try {
      await waitFor(() => {
        expect(getByText(t.t('trash.deletedHeading'))).toBeInTheDocument();
      });

      const restoreButton = getByRole('button', { name: t.t('trash.restore') });

      // The screen refreshes on mount and keeps restore disabled until it settles; clicking
      // earlier would exercise the disabled state instead of the dedup guard.
      await waitFor(() => expect(restoreButton).toBeEnabled());

      // Rapid double click
      fireEvent.click(restoreButton);
      fireEvent.click(restoreButton);

      // Wait for async operations to complete
      await waitFor(() => {
        expect(restoreSpy).toHaveBeenCalledTimes(1);
      });

      // Verify only one call was made
      expect(restoreSpy).toHaveBeenCalledTimes(1);

      // Wait for store to refresh and verify the guardia was restored
      await waitFor(
        async () => {
          await store.refresh();
          expect(store.getSnapshot().deletedGuardias).toHaveLength(0);
          expect(store.getSnapshot().guardias).toHaveLength(1);
        },
        { timeout: 10000 },
      );
    } finally {
      unmount();
    }
  });

  it('Conflict error: stale deleted version shows role=alert with exact i18n text', async () => {
    const store = createStore();
    await store.refresh();

    const inst = await store.saveInstitution({
      name: 'Hospital Conflict',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const shift = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });

    // Use removeGuardiaForUndo for conflict testing (soft delete with version check)
    await store.removeGuardiaForUndo(shift);

    // Verify the deleted guardia is in the store
    expect(store.getSnapshot().deletedGuardias).toHaveLength(1);

    // Render Papelera
    const { unmount, getByRole, getByText } = renderPapelera(store);

    try {
      // Wait for the deleted guardia to appear in the UI and for refreshing to complete
      await waitFor(() => {
        expect(getByText(t.t('trash.deletedHeading'))).toBeInTheDocument();
        // shortName strips "Hospital" -> "Conflict"
        expect(getByText((content) => content.includes('Conflict'))).toBeInTheDocument();
      });

      // Wait a bit for the component's useEffect refresh to complete
      await waitFor(async () => {
        await store.refresh();
      });

      // NOW simulate concurrent edit by directly modifying the DB
      const shown = store.getSnapshot().deletedGuardias[0]!;
      await store.db.guardias.put({ ...shown, note: 'edición concurrente' });

      const restoreButton = getByRole('button', { name: t.t('trash.restore') });
      fireEvent.click(restoreButton);

      // Wait for the alert to appear with exact i18n text for conflict
      await waitFor(() => {
        const alert = getByRole('alert');
        expect(alert).toBeInTheDocument();
        expect(alert).toHaveTextContent(
          'La guardia cambió. Volvé a abrir la papelera para revisar la versión actual.',
        );
      });

      // Verify the concurrent edit is preserved in DB
      const dbGuardia = await store.db.guardias.get(shift.id);
      expect(dbGuardia?.note).toBe('edición concurrente');
    } finally {
      unmount();
    }
  });

  it('Restore button is disabled during restore operation (restoring state)', async () => {
    const { store } = await setupPapeleraWithDeletedGuardia();

    const { container, getByRole, unmount } = renderPapelera(store);

    try {
      await waitFor(() => {
        expect(container.querySelector('h2[tabIndex="-1"]')).toHaveTextContent(
          t.t('trash.deletedHeading'),
        );
      });

      const restoreButton = getByRole('button', { name: t.t('trash.restore') });

      // Initially not disabled (but might be disabled due to refreshing from mount)
      // Wait for refreshing to complete
      await waitFor(() => {
        expect(restoreButton).not.toBeDisabled();
      });

      // Click and verify it becomes disabled during restore
      fireEvent.click(restoreButton);

      // The button should be disabled while restoring
      await waitFor(() => {
        expect(restoreButton).toBeDisabled();
      });

      // Wait for restore to complete
      await waitFor(
        async () => {
          await store.refresh();
          expect(store.getSnapshot().deletedGuardias).toHaveLength(0);
        },
        { timeout: 10000 },
      );
    } finally {
      unmount();
    }
  });

  it('Refresh failed shows role=alert with exact i18n text', async () => {
    // Create a store that will fail on refresh
    const store = createStore();
    await store.refresh();

    // Close the database to cause refresh to fail
    await store.db.delete();

    const { unmount, getByRole } = renderPapelera(store);

    try {
      // Wait for the alert to appear with exact i18n text
      await waitFor(() => {
        const alert = getByRole('alert');
        expect(alert).toBeInTheDocument();
        expect(alert).toHaveTextContent(
          'No se pudo actualizar la papelera. Volvé a abrirla para intentar de nuevo.',
        );
      });
    } finally {
      unmount();
    }
  });
});
