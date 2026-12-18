// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { AjustesScreen } from '../src/screens/AjustesScreen';
import { FinanzasScreen } from '../src/screens/FinanzasScreen';
import { PerfilScreen } from '../src/screens/PerfilScreen';

const dbs: SunDatabase[] = [];
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

async function makeStore() {
  const today = '2026-12-01T12:00:00Z';
  const db = new SunDatabase('sun-csv-test-' + dbs.length);
  dbs.push(db);
  const store = new SunStore({ db, clock: { now: () => today }, nowDate: () => new Date(today) });
  await store.refresh();
  const institution = await store.saveInstitution({
    name: 'Clínica Ñandutí',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: 50_000, feriado: 50_000 },
      nocturna: { semana: 50_000, finde: 50_000, feriado: 50_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.saveGuardia(institution.id, {
    date: '2026-11-27',
    start: '07:00',
    end: '19:00',
    note: '=texto ficticio',
  });
  return { store, institution };
}

it('offers all dates for an empty month and downloads a single BOM-prefixed file', async () => {
  const { store } = await makeStore();
  let downloaded = '';
  const createUrl = vi.fn<(blob: Blob) => string>(() => 'blob:csv-test');
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, {
      createObjectURL: createUrl,
      revokeObjectURL: vi.fn(),
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloaded = this.download;
  });
  render(
    <SunProvider store={store} remote={null}>
      <AjustesScreen onNavigate={vi.fn()} />
    </SunProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Exportar planilla (CSV / Excel)' }));
  const sheet = within(screen.getByRole('dialog', { name: 'Exportar planilla' }));
  const action = sheet.getByRole<HTMLButtonElement>('button', { name: 'Descargar CSV' });
  expect(action.disabled).toBe(true);
  fireEvent.click(sheet.getByRole('button', { name: 'Cambiar a Todo' }));
  expect(action.disabled).toBe(false);
  fireEvent.click(action);
  expect(downloaded).toBe('sun-guardias-todo.csv');
  expect(createUrl).toHaveBeenCalledTimes(1);
  const blob = createUrl.mock.calls[0]![0];
  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
  expect(Array.from(bytes.slice(0, 3))).toEqual([239, 187, 191]);
  const decoded = new TextDecoder().decode(bytes);
  expect(decoded).toContain('Fecha;Instituci\u00f3n;');
  expect(decoded).toContain('Cl\u00ednica \u00d1andut\u00ed;');
  expect(decoded).toContain('\r\n');
  expect(decoded).toContain("'=texto ficticio");
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText(/Descarga iniciada/).closest('[role="status"]')).toBeTruthy();
});

it.each(['mobile', 'desktop'])(
  'inherits the Finanzas period, lens and institution on %s',
  async (layout) => {
    const { store, institution } = await makeStore();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: layout === 'desktop' && query.includes('960px'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    render(
      <SunProvider store={store} remote={null}>
        <FinanzasScreen
          activeLens="finanzas"
          initialPeriodFilter="2026-11"
          initialInstitutionId={institution.id}
          onNavigate={vi.fn()}
        />
      </SunProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV / Excel' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Exportar planilla' }));
    expect(sheet.getByRole<HTMLInputElement>('radio', { name: 'Cobros' }).checked).toBe(true);
    expect(sheet.getByRole<HTMLInputElement>('radio', { name: /noviembre.*2026/i }).checked).toBe(
      true,
    );
    expect(sheet.getByText(/Solo Cl/i)).toBeTruthy();
    expect(sheet.getByText(/sun-cobros-2026-11.csv/)).toBeTruthy();
    fireEvent.click(sheet.getByRole('button', { name: 'Todas' }));
    expect(sheet.queryByText(/Solo Cl/i)).toBeNull();
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: () => {
          throw new Error('test download failure');
        },
      }),
    );
    fireEvent.click(sheet.getByRole('button', { name: 'Descargar CSV' }));
    expect((await sheet.findByRole('alert')).textContent).toContain('No se pudo generar');
    expect(sheet.getByRole<HTMLInputElement>('radio', { name: 'Cobros' }).checked).toBe(true);
  },
);

it('opens the shared export sheet from the desktop profile and restores focus on Escape', async () => {
  const { store } = await makeStore();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('960px'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  render(
    <SunProvider store={store} remote={null}>
      <PerfilScreen onNavigate={vi.fn()} />
    </SunProvider>,
  );
  const trigger = screen.getByRole('button', { name: 'Exportar planilla (CSV / Excel)' });
  trigger.focus();
  fireEvent.click(trigger);
  const sheet = screen.getByRole('dialog', { name: 'Exportar planilla' });
  expect(within(sheet).getByRole<HTMLInputElement>('radio', { name: 'Guardias' }).checked).toBe(
    true,
  );
  fireEvent.keyDown(sheet, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});
