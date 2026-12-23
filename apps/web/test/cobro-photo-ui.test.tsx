// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { LoteScreen } from '../src/screens/LoteScreen';

// V12-1, approved drawing "Foto do comprovante": field in the cobro sheet, card on the paid lote,
// full-screen viewer with Compartir and Quitar foto.

const dbs: SunDatabase[] = [];
const PHOTO = { dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', width: 1200, height: 1600 };

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

async function setup() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  const db = new SunDatabase(`sun-photo-ui-${crypto.randomUUID()}`);
  dbs.push(db);
  const store = new SunStore({
    db,
    nativeBridge: null,
    nowDate: () => new Date('2026-12-03T12:00:00Z'),
  });
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'IPS Ingavi',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: 60_000, feriado: 80_000 },
      nocturna: { semana: 65_000, finde: 75_000, feriado: 90_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.saveGuardia(inst.id, { date: '2026-11-03', start: '07:00', end: '19:00' });
  const key = `${inst.id}|2026-11`;
  const view = render(
    <SunProvider store={store} remote={null}>
      <LoteScreen batchKey={key} onNavigate={() => {}} />
    </SunProvider>,
  );
  await act(async () => {});
  return { store, inst, view };
}

describe('V12-1 receipt photo screens', () => {
  it('offers the optional photo in the cobro sheet', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: /Marcar cobrado/ }));
    expect(screen.getByText('COMPROBANTE · OPCIONAL')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Agregar foto del comprobante/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('Sacala con la cámara o elegila de tu galería.')).toBeInTheDocument();
  });

  it('shows Sin comprobante on a paid lote, then the photo with Ver once saved', async () => {
    const { store, inst } = await setup();
    const cobro = await act(() =>
      store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-02' }),
    );
    await act(async () => {});
    expect(screen.getByText('Sin comprobante')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeInTheDocument();

    await act(() => store.saveCobroPhoto(cobro.id, PHOTO));
    await act(async () => {});
    expect(screen.getByText('Guardado con el cobro del 2 dic')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Comprobante' })).toHaveAttribute('src', PHOTO.dataUrl);
  });

  it('opens the photo full screen and removes it only after confirming', async () => {
    const { store, inst } = await setup();
    const cobro = await act(() =>
      store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-02' }),
    );
    await act(() => store.saveCobroPhoto(cobro.id, PHOTO));
    await act(async () => {});

    fireEvent.click(screen.getByRole('button', { name: 'Ver' }));
    const viewer = screen.getByRole('dialog', { name: 'Comprobante' });
    expect(viewer).toHaveTextContent('IPS Ingavi · Noviembre · cobrado el 2 dic');
    expect(within(viewer).getByRole('button', { name: /Compartir/ })).toBeInTheDocument();

    fireEvent.click(within(viewer).getByRole('button', { name: /Quitar foto/ }));
    expect(screen.getByText('¿Quitar la foto del comprobante?')).toBeInTheDocument();
    expect(await store.getCobroPhoto(cobro.id)).not.toBeNull();

    const confirm = screen.getAllByRole('button', { name: /Quitar foto/ }).at(-1)!;
    await act(async () => {
      fireEvent.click(confirm);
    });
    await act(async () => {});
    expect(await store.getCobroPhoto(cobro.id)).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Comprobante' })).not.toBeInTheDocument();
    expect(screen.getByText('Sin comprobante')).toBeInTheDocument();
  });

  it('warns that unmarking also deletes the photo', async () => {
    const { store, inst } = await setup();
    const cobro = await act(() =>
      store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-02' }),
    );
    await act(() => store.saveCobroPhoto(cobro.id, PHOTO));
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: /Desmarcar cobro/ }));
    expect(screen.getByText(/También se borra la foto del comprobante\./)).toBeInTheDocument();
  });
});
