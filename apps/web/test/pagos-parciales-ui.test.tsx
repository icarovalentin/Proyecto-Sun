// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { LoteScreen } from '../src/screens/LoteScreen';

// V2-3, approved drawing "Pagamentos parciais".

const dbs: SunDatabase[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

async function setup(partialPayments = true) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  const db = new SunDatabase(`sun-pagos-ui-${crypto.randomUUID()}`);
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
  render(
    <SunProvider store={store} remote={null}>
      <LoteScreen
        batchKey={`${inst.id}|2026-11`}
        onNavigate={() => {}}
        partialPayments={partialPayments}
      />
    </SunProvider>,
  );
  await act(async () => {});
  const batch = () => store.getSnapshot().batches.find((b) => b.institutionId === inst.id)!;
  return { store, inst, batch };
}

function openSheetWith(amount: string) {
  fireEvent.click(screen.getByRole('button', { name: /Marcar cobrado/ }));
  fireEvent.change(screen.getByLabelText('MONTO RECIBIDO'), { target: { value: amount } });
}

describe('V2-3 partial payment screens', () => {
  it('asks whether a smaller amount is partial and keeps the lote open', async () => {
    const { batch } = await setup();
    openSheetWith('200.000');
    expect(screen.getByText(/¿Cómo lo anotamos\?/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Es un pago parcial/)).toBeChecked();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar pago/ }));
    });
    await vi.waitFor(() => expect(batch()).toMatchObject({ paidSoFar: 200_000, cobro: null }));
    expect(screen.getByText('Cobro parcial')).toBeInTheDocument();
    expect(screen.getByText('PAGOS RECIBIDOS')).toBeInTheDocument();
    expect(screen.getByText(/^Cobrado .*200\.000$/)).toBeInTheDocument();
    expect(screen.getByText(/^Falta .*400\.000$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Registrar otro pago/ })).toBeInTheDocument();
  });

  it('closes short when the person says no more will come', async () => {
    const { batch } = await setup();
    openSheetWith('200.000');
    fireEvent.click(screen.getByLabelText(/Me pagaron menos y no va a haber más/));
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /^Marcar cobrado$/ }).at(-1)!);
    });
    await vi.waitFor(() => expect(batch()).toMatchObject({ status: 'cobrado', received: 200_000 }));
  });

  it('closes the lote when the next payment covers what is left', async () => {
    const { store, inst, batch } = await setup();
    await act(() =>
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Registrar otro pago/ }));
    expect(
      (screen.getByLabelText('MONTO RECIBIDO') as HTMLInputElement).value.replace(/\D/g, ''),
    ).toBe('400000');
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /^Marcar cobrado$/ }).at(-1)!);
    });
    await vi.waitFor(() => expect(batch().status).toBe('cobrado'));
  });

  it('says so, and saves nothing, when the next payment goes past what is left', async () => {
    const { store, inst, batch } = await setup();
    await act(() =>
      store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Registrar otro pago/ }));
    fireEvent.change(screen.getByLabelText('MONTO RECIBIDO'), { target: { value: '500.000' } });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /^Marcar cobrado$/ }).at(-1)!);
    });
    expect(
      screen.getByText('El pago supera lo que falta cobrar de este lote.'),
    ).toBeInTheDocument();
    expect(batch()).toMatchObject({ paidSoFar: 200_000, cobro: null });
  });

  it('saves once when the save button is tapped twice', async () => {
    const { store, batch } = await setup();
    const spy = vi.spyOn(store, 'addBatchPayment');
    openSheetWith('200.000');
    const save = screen.getByRole('button', { name: /Guardar pago/ });
    await act(async () => {
      fireEvent.click(save);
      fireEvent.click(save);
    });
    await vi.waitFor(() => expect(batch()).toMatchObject({ paidSoFar: 200_000 }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(batch().pagos).toHaveLength(1);
  });

  it('keeps the sheet open with a message when the save fails', async () => {
    const { store, batch } = await setup();
    vi.spyOn(store, 'addBatchPayment').mockRejectedValueOnce(new Error('disk full'));
    openSheetWith('200.000');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar pago/ }));
    });
    expect(screen.getByText('No se pudo guardar el cobro. Intentá de nuevo.')).toBeInTheDocument();
    expect(screen.getByLabelText('MONTO RECIBIDO')).toBeInTheDocument();
    expect(batch()).toMatchObject({ paidSoFar: 0, cobro: null });
  });

  it('saves once when the person retries after a save that wrote but then failed', async () => {
    const { store, batch } = await setup();
    const original = store.addBatchPayment.bind(store);
    vi.spyOn(store, 'addBatchPayment').mockImplementationOnce(async (...args) => {
      await original(...args);
      throw new Error('reload failed');
    });
    openSheetWith('200.000');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar pago/ }));
    });
    // The real write runs on IndexedDB first, so the message comes a moment later.
    await vi.waitFor(() =>
      expect(
        screen.getByText('No se pudo guardar el cobro. Intentá de nuevo.'),
      ).toBeInTheDocument(),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar pago/ }));
    });
    await vi.waitFor(() => expect(screen.queryByLabelText('MONTO RECIBIDO')).toBeNull());
    expect(batch()).toMatchObject({ paidSoFar: 200_000 });
    expect(batch().pagos).toHaveLength(1);
  });

  it('keeps the edit visible, and saves nothing more, when the retry has another amount', async () => {
    const { store, batch } = await setup();
    const original = store.addBatchPayment.bind(store);
    vi.spyOn(store, 'addBatchPayment').mockImplementationOnce(async (...args) => {
      await original(...args);
      throw new Error('reload failed');
    });
    openSheetWith('200.000');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar pago/ }));
    });
    await vi.waitFor(() =>
      expect(
        screen.getByText('No se pudo guardar el cobro. Intentá de nuevo.'),
      ).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText('MONTO RECIBIDO'), { target: { value: '250.000' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar pago/ }));
    });
    await vi.waitFor(() =>
      expect(
        screen.getByText(
          'Este pago ya quedó guardado. Cerrá y revisá la lista de pagos antes de cambiarlo.',
        ),
      ).toBeInTheDocument(),
    );
    expect(batch().pagos).toHaveLength(1);
    expect(batch().paidSoFar).toBe(200_000);
  });

  it('says so when unmarking the cobro fails', async () => {
    const { store, inst, batch } = await setup();
    await act(async () => {
      await store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-02', amountReceived: null });
    });
    vi.spyOn(store, 'unmarkBatchPaid').mockRejectedValueOnce(new Error('disk full'));
    fireEvent.click(screen.getAllByRole('button', { name: /Desmarcar cobro/ }).at(0)!);
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /Desmarcar cobro/ }).at(-1)!);
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No se pudo desmarcar el cobro. Intentá de nuevo.',
    );
    expect(batch().status).toBe('cobrado');
  });

  it('lists the partial payments that go before unmarking a cobro they closed', async () => {
    const { store, inst, batch } = await setup();
    await act(async () => {
      await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-02', amount: 200_000 });
      await store.addBatchPayment(inst.id, '2026-11', { paidOn: '2026-12-03', amount: 400_000 });
    });
    expect(batch().status).toBe('cobrado');
    fireEvent.click(screen.getAllByRole('button', { name: /Desmarcar cobro/ }).at(0)!);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('También se borran los 2 pagos parciales');
    expect(dialog).toHaveTextContent(/200\.000/);
    expect(dialog).toHaveTextContent(/400\.000/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Desmarcar y borrar pagos' }));
    });
    await vi.waitFor(() => expect(batch()).toMatchObject({ cobro: null, paidSoFar: 0, pagos: [] }));
  });

  it('keeps the usual unmark dialog for a cobro marked at once', async () => {
    const { store, inst } = await setup();
    await act(async () => {
      await store.markBatchPaid(inst.id, '2026-11', { paidOn: '2026-12-02', amountReceived: null });
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Desmarcar cobro/ }).at(0)!);
    expect(screen.getByRole('alertdialog')).not.toHaveTextContent('pagos parciales');
    expect(screen.queryByRole('button', { name: 'Desmarcar y borrar pagos' })).toBeNull();
  });

  it('shows the receipt photo only when the payment closes the lote', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: /Marcar cobrado/ }));
    const amountInput = screen.getByLabelText('MONTO RECIBIDO') as HTMLInputElement;
    const full = amountInput.value;
    expect(screen.getByText('COMPROBANTE · OPCIONAL')).toBeInTheDocument();
    for (const invalid of ['', 'abc', '0']) {
      fireEvent.change(amountInput, { target: { value: invalid } });
      expect(screen.queryByText('COMPROBANTE · OPCIONAL')).not.toBeInTheDocument();
    }
    fireEvent.change(amountInput, { target: { value: '1.000' } });
    expect(screen.queryByText('COMPROBANTE · OPCIONAL')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Me pagaron menos y no va a haber más/));
    expect(screen.getByText('COMPROBANTE · OPCIONAL')).toBeInTheDocument();
    fireEvent.change(amountInput, { target: { value: full } });
    expect(screen.getByText('COMPROBANTE · OPCIONAL')).toBeInTheDocument();
  });

  it('works as before while the feature is off', async () => {
    const { batch } = await setup(false);
    openSheetWith('200.000');
    expect(screen.queryByText(/¿Cómo lo anotamos\?/)).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /^Marcar cobrado$/ }).at(-1)!);
    });
    await vi.waitFor(() =>
      expect(batch()).toMatchObject({ status: 'cobrado', received: 200_000, paidSoFar: 0 }),
    );
  });
});
