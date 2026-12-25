// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { createTranslator } from '@sun/i18n';
import { SunApp } from '../src/App';
import { useCsvExport } from '../src/components/ExportCsvSheet';
import { SolSheet } from '../src/components/Overlays';
import { createAuthController, type AuthController } from '../src/data/auth';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { changePageAfterSheets, installBackHandler } from '../src/navigation/sheetBack';
import { RevenueGoalCard } from '../src/resumen/RevenueGoalCard';
import { LoteScreen } from '../src/screens/LoteScreen';

vi.mock('../src/screens/CalendarioScreen', () => ({
  CalendarioScreen: ({
    onNavigate,
  }: {
    onNavigate: (route: 'registro', opts: { date: string }) => void;
  }) => (
    <button onClick={() => onNavigate('registro', { date: '2026-12-03' })}>Abrir registro</button>
  ),
}));

const labels = { expand: 'Expandir panel', collapse: 'Reducir panel', close: 'Cerrar' };
const dbs: SunDatabase[] = [];

beforeEach(() => installBackHandler());
afterEach(async () => {
  cleanup();
  // Let the steps back that closing sheets take finish before the next test.
  await new Promise((done) => setTimeout(done, 30));
  delete window.sunHandleBack;
  for (const db of dbs.splice(0)) await db.delete();
});

/** What MainActivity.java asks; false means it goes back a page or leaves the app. */
function pressBack() {
  let handled: boolean | undefined;
  act(() => {
    handled = window.sunHandleBack?.();
  });
  return handled;
}

async function makeStore() {
  const db = new SunDatabase(`sheet-back-${crypto.randomUUID()}`);
  dbs.push(db);
  const store = new SunStore({
    db,
    nativeBridge: null,
    nowDate: () => new Date('2026-12-03T12:00:00Z'),
  });
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'Clínica Ficticia',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: 60_000, feriado: 80_000 },
      nocturna: { semana: 65_000, finde: 75_000, feriado: 90_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  return { store, inst };
}

describe('Android back with a sheet open', () => {
  it('goes back a page as always when there is no sheet', () => {
    expect(pressBack()).toBe(false);
  });

  it('closes only the top sheet, one per press', () => {
    function Two({ top }: { top: boolean }) {
      return (
        <>
          <SolSheet label="Abajo" draggableLabels={labels} onClose={closeBottom}>
            <p>Abajo</p>
          </SolSheet>
          {top && (
            <SolSheet label="Arriba" draggableLabels={labels} onClose={closeTop}>
              <p>Arriba</p>
            </SolSheet>
          )}
        </>
      );
    }
    const closeBottom = vi.fn();
    const closeTop = vi.fn();
    const { rerender, unmount } = render(<Two top />);
    expect(pressBack()).toBe(true);
    expect(closeTop).toHaveBeenCalledTimes(1);
    expect(closeBottom).not.toHaveBeenCalled();
    rerender(<Two top={false} />);
    expect(pressBack()).toBe(true);
    expect(closeBottom).toHaveBeenCalledTimes(1);
    unmount();
    expect(pressBack()).toBe(false);
  });

  it('a sheet that never closes leaves the press to the page', () => {
    render(
      <SolSheet label="Aviso" draggableLabels={labels}>
        <p>Aviso</p>
      </SolSheet>,
    );
    expect(pressBack()).toBe(false);
  });

  it('Meta mensual: ignores the press while saving, then closes and keeps the draft', async () => {
    let failSave: (error: Error) => void = () => {};
    render(
      <RevenueGoalCard
        t={createTranslator('PY')}
        avgPerMonth={0}
        snapshot={{
          period: '2026-12',
          generated: 0,
          goal: null,
          percent: 0,
          barPercent: 0,
          status: 'empty',
        }}
        onSave={() => new Promise<void>((_, reject) => (failSave = reject))}
        onRemove={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Definir meta' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '450000' } });
    const typed = (screen.getByRole('textbox') as HTMLInputElement).value;
    fireEvent.click(screen.getByRole('button', { name: 'Guardar meta' }));

    expect(pressBack()).toBe(true);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await act(async () => failSave(new Error('ficticio')));
    expect(pressBack()).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressBack()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Definir meta' }));
    expect(screen.getByRole('textbox')).toHaveValue(typed);
  });

  it('Exportar CSV: closes the sheet and stays on the screen', async () => {
    const { store } = await makeStore();
    function Screen() {
      const { openCsv, csvSheet } = useCsvExport();
      return (
        <>
          <button onClick={openCsv}>Exportar</button>
          {csvSheet}
        </>
      );
    }
    render(
      <SunProvider store={store} remote={null}>
        <Screen />
      </SunProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exportar' }));
    expect(screen.getByRole('dialog', { name: 'Exportar planilla' })).toBeInTheDocument();
    expect(pressBack()).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar' })).toBeInTheDocument();
  });

  it('Pago del lote: closes the sheet and stays on the lote', async () => {
    const { store, inst } = await makeStore();
    await store.saveGuardia(inst.id, { date: '2026-11-03', start: '07:00', end: '19:00' });
    const onNavigate = vi.fn();
    render(
      <SunProvider store={store} remote={null}>
        <LoteScreen batchKey={`${inst.id}|2026-11`} onNavigate={onNavigate} />
      </SunProvider>,
    );
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: /Marcar cobrado/ }));
    expect(screen.getByRole('dialog', { name: '¿Te pagaron este lote?' })).toBeInTheDocument();
    expect(pressBack()).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Marcar cobrado/ })).toBeInTheDocument();
  });

  it('Repetir guardia: closes first, never shows over another screen, and comes back whole', async () => {
    window.history.replaceState({}, '', '#/calendario');
    const { store } = await makeStore();
    const user = { id: 'ficticio', email: 'ficticio@example.test', name: 'Persona Ficticia' };
    const auth: AuthController = {
      ...createAuthController(null),
      configured: true,
      getUser: async () => user,
      subscribe(listener) {
        listener(user, 'INITIAL_SESSION');
        return () => {};
      },
    };
    render(<SunApp initialRoute="calendario" store={store} auth={auth} remote={null} />);
    const note = () => screen.getByPlaceholderText(/^Opcional:/) as HTMLInputElement;
    const sheet = () => screen.queryByRole('dialog', { name: 'Repetir guardia' });
    const apply = () => screen.queryByRole('button', { name: /Aplicar serie/ });

    fireEvent.click(await screen.findByText('Abrir registro'));
    fireEvent.click(await screen.findByText(/MÁS OPCIONES/i));
    fireEvent.change(note(), { target: { value: 'nota ficticia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));
    expect(sheet()).toBeInTheDocument();
    const entries = window.history.length;
    expect(pressBack()).toBe(true);
    expect(sheet()).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#/registro');
    expect(window.history.length).toBe(entries);
    expect(note()).toHaveValue('nota ficticia');
    expect(pressBack()).toBe(false);

    // On the web, the browser's back button closes the sheet too, and stays on the page.
    await waitFor(() => expect(guarded()).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));
    expect(sheet()).toBeInTheDocument();
    window.history.back();
    await waitFor(() => expect(sheet()).not.toBeInTheDocument());
    expect(window.location.hash).toBe('#/registro');
    expect(note()).toHaveValue('nota ficticia');
    expect(apply()).not.toBeInTheDocument();
    // The next back press leaves the page, as always.
    window.history.back();
    await waitFor(() => expect(screen.getByText('Abrir registro')).toBeInTheDocument());
  });
});

/** The extra history entry an open sheet keeps on the web. */
const guarded = () => typeof window.history.state?.sunSheetGuard === 'number';
const settle = () => act(() => new Promise((done) => setTimeout(done, 30)));

function OneSheet({ closable = true, saving = false }: { closable?: boolean; saving?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = closable && !saving ? () => setOpen(false) : undefined;
  return (
    <>
      <button onClick={() => setOpen(true)}>Exportar</button>
      {open && (
        <SolSheet
          label="Exportar planilla"
          draggableLabels={labels}
          onClose={closable ? close : undefined}
        >
          <p>contenido</p>
        </SolSheet>
      )}
    </>
  );
}

describe('web back button with a sheet open', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '#/antes');
    window.history.pushState({}, '', '#/ajustes');
  });
  const dialog = () => screen.queryByRole('dialog', { name: /Exportar planilla|Hoja B/ });

  it('closes Exportar planilla and stays on the page; its own button drops the entry', async () => {
    render(<OneSheet />);
    fireEvent.click(screen.getByText('Exportar'));
    expect(dialog()).toBeInTheDocument();
    expect(guarded()).toBe(true);
    window.history.back();
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(window.location.hash).toBe('#/ajustes');
    expect(guarded()).toBe(false);

    fireEvent.click(screen.getByText('Exportar'));
    expect(guarded()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(guarded()).toBe(false));
    expect(window.location.hash).toBe('#/ajustes');
    // Nothing left over: the next back press leaves the page.
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe('#/antes'));
  });

  it('keeps its entry when back comes while it is saving', async () => {
    const { rerender } = render(<OneSheet />);
    fireEvent.click(screen.getByText('Exportar'));
    rerender(<OneSheet saving />);
    window.history.back();
    await settle();
    expect(dialog()).toBeInTheDocument();
    await waitFor(() => expect(guarded()).toBe(true));
    rerender(<OneSheet />);
    window.history.back();
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(window.location.hash).toBe('#/ajustes');
  });

  it('a sheet that never closes adds no entry and leaves back to the page', async () => {
    render(<OneSheet closable={false} />);
    fireEvent.click(screen.getByText('Exportar'));
    expect(dialog()).toBeInTheDocument();
    expect(guarded()).toBe(false);
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe('#/antes'));
  });

  it('one sheet closing as another opens keeps one entry, and back closes the new one', async () => {
    const length = window.history.length;
    function Switch() {
      const [which, setWhich] = useState<'a' | 'b' | null>(null);
      return (
        <>
          <button onClick={() => setWhich('a')}>Abrir A</button>
          {which === 'a' && (
            <SolSheet
              label="Exportar planilla"
              draggableLabels={labels}
              onClose={() => setWhich(null)}
            >
              <button onClick={() => setWhich('b')}>Cambiar</button>
            </SolSheet>
          )}
          {which === 'b' && (
            <SolSheet label="Hoja B" draggableLabels={labels} onClose={() => setWhich(null)}>
              <p>b</p>
            </SolSheet>
          )}
        </>
      );
    }
    render(<Switch />);
    fireEvent.click(screen.getByText('Abrir A'));
    fireEvent.click(screen.getByText('Cambiar'));
    await settle();
    expect(screen.getByRole('dialog', { name: 'Hoja B' })).toBeInTheDocument();
    expect(guarded()).toBe(true);
    expect(window.history.length).toBe(length + 1);
    window.history.back();
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(window.location.hash).toBe('#/ajustes');
  });

  it('works the same when React mounts the sheet twice (StrictMode)', async () => {
    render(
      <StrictMode>
        <OneSheet />
      </StrictMode>,
    );
    fireEvent.click(screen.getByText('Exportar'));
    await settle();
    expect(dialog()).toBeInTheDocument();
    expect(guarded()).toBe(true);
    window.history.back();
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(window.location.hash).toBe('#/ajustes');
  });

  it('opening another page from a sheet: one back returns to the page', async () => {
    const { unmount } = render(<OneSheet />);
    fireEvent.click(screen.getByText('Exportar'));
    act(() => changePageAfterSheets(() => window.history.pushState({}, '', '#/registro')));
    unmount();
    await waitFor(() => expect(window.location.hash).toBe('#/registro'));
    await settle();
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe('#/ajustes'));
    expect(guarded()).toBe(false);
  });

  it('switching tab with a sheet open keeps the new tab', async () => {
    const { unmount } = render(<OneSheet />);
    fireEvent.click(screen.getByText('Exportar'));
    act(() => changePageAfterSheets(() => window.history.replaceState({}, '', '#/finanzas')));
    unmount();
    await waitFor(() => expect(window.location.hash).toBe('#/finanzas'));
    await settle();
    expect(window.location.hash).toBe('#/finanzas');
    expect(guarded()).toBe(false);
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe('#/antes'));
  });
});

it('MainActivity asks the app before going back a page', () => {
  const read = (path: string) => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8');
  const activity = read('android/app/src/main/java/com/kodaapps/sun/MainActivity.java');
  expect(activity).toContain('window.sunHandleBack ? window.sunHandleBack() : false');
  expect(activity).toContain('if (!"true".equals(handled)) goBackOrFinish(webView);');
  expect(read('src/main.tsx')).toContain('installBackHandler();');
});
