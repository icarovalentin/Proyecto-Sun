// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';
import { RegistroScreen } from '../src/screens/RegistroScreen';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function makeStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-real-gestures-${++seq}`);
  dbs.push(db);
  return new SunStore({
    db,
    clock: fakeClock(nowIso),
    nativeBridge: null,
    nowDate: () => new Date(nowIso),
  });
}

beforeEach(() => {
  Element.prototype.setPointerCapture = function () {};
  Element.prototype.releasePointerCapture = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
    this: HTMLElement,
  ) {
    return [new DOMRect(0, 0, 100, 44)] as unknown as DOMRectList;
  });
});

afterEach(async () => {
  cleanup();
  document.body.style.overflow = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

describe('Confirmed real gestures on CalendarioScreen & RegistroScreen', () => {
  it('double-tapping an empty day opens Registro pre-filled without auto-save; busy day ignores double-tap', async () => {
    const store = makeStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-12-03', start: '07:00', end: '19:00' });

    const onNavigate = vi.fn();
    const view = render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={onNavigate} />
      </SunProvider>,
    );

    // Busy day double-click does NOT quick-open Registro
    const busyCell = view.container.querySelector<HTMLButtonElement>(
      'button[data-date="2026-12-03"]',
    )!;
    fireEvent.dblClick(busyCell);
    expect(onNavigate).not.toHaveBeenCalled();

    // Single click on empty day still opens the Free Day sheet immediately
    const emptyCell = view.container.querySelector<HTMLButtonElement>(
      'button[data-date="2026-12-09"]',
    )!;
    fireEvent.click(emptyCell);
    expect(screen.getByRole('dialog')).toHaveTextContent('DÍA LIBRE');
    expect(onNavigate).not.toHaveBeenCalled();

    // Double-click on empty day opens Registro with date pre-filled and creates 0 new guardias
    fireEvent.dblClick(emptyCell);
    expect(onNavigate).toHaveBeenCalledWith('registro', { date: '2026-12-09' });
    expect(store.getSnapshot().guardias).toHaveLength(1);
  });

  it('requires explicit confirmation before moving a real guardia, supports Undo, and blocks locked shifts', async () => {
    const store = makeStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const shift = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });

    const view = render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={() => {}} />
      </SunProvider>,
    );

    // Open day 3 sheet and initiate move via accessible Mover button
    fireEvent.click(view.container.querySelector('button[data-date="2026-12-03"]')!);
    fireEvent.click(screen.getByRole('button', { name: 'Mover IPS Ingavi' }));
    expect(screen.getByText(/Elegí el día de destino/)).toBeInTheDocument();

    // Pick holiday Dec 8 -> opens confirmation dialog BEFORE mutating
    fireEvent.click(view.container.querySelector('button[data-date="2026-12-08"]')!);
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(confirmDialog).toHaveTextContent('¿Mover esta guardia?');
    expect(confirmDialog).toHaveTextContent('₲ 960.000');
    expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');

    // Cancel preserves original date
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');

    // Drag & drop also requires confirmation
    fireEvent.click(view.container.querySelector('button[data-date="2026-12-03"]')!);
    const dayShiftCard = screen.getByRole('button', { name: /IPS Ingavi.*Diurna/ });
    const dt = { setData: vi.fn(), getData: () => shift.id };
    fireEvent.dragStart(dayShiftCard, { dataTransfer: dt });
    const targetCell = view.container.querySelector('button[data-date="2026-12-08"]')!;
    fireEvent.dragOver(targetCell, { dataTransfer: dt });
    fireEvent.drop(targetCell, { dataTransfer: dt });

    await screen.findByRole('alertdialog');
    expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');

    // Confirm moves the shift and displays Undo toast
    fireEvent.click(screen.getByRole('button', { name: 'Guardar fecha' }));
    await waitFor(() => {
      expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-08');
      expect(store.getSnapshot().guardias[0]!.amount).toBe(960_000);
    });

    const undoBtn = await screen.findByRole('button', { name: 'Deshacer' });
    fireEvent.click(undoBtn);
    await waitFor(() => {
      expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');
      expect(store.getSnapshot().guardias[0]!.amount).toBe(600_000);
    });

    // Paid batch locks move and never shows Mover button or confirmation dialog
    await store.markBatchPaid(inst.id, '2026-12', { paidOn: '2026-12-28' });
    fireEvent.click(view.container.querySelector('button[data-date="2026-12-03"]')!);
    expect(screen.queryByRole('button', { name: 'Mover IPS Ingavi' })).not.toBeInTheDocument();
  });

  it('activates move target picker via touch long-press and cancels long-press on scroll drift', async () => {
    const store = makeStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-12-03', start: '07:00', end: '19:00' });

    const view = render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={() => {}} />
      </SunProvider>,
    );

    fireEvent.click(view.container.querySelector('button[data-date="2026-12-03"]')!);
    const shiftCard = screen.getByRole('button', { name: /IPS Ingavi.*Diurna/ });

    vi.useFakeTimers();
    try {
      // Drift > 10px cancels long-press
      fireEvent.pointerDown(shiftCard, { pointerId: 1, clientX: 50, clientY: 50 });
      fireEvent.pointerMove(shiftCard, { pointerId: 1, clientX: 50, clientY: 80 });
      act(() => {
        vi.advanceTimersByTime(450);
      });
      expect(screen.queryByText(/Elegí el día de destino/)).not.toBeInTheDocument();
      fireEvent.pointerUp(shiftCard, { pointerId: 1 });

      // Steady hold >= 400ms enters target-pick mode without navigating to guardia detail
      fireEvent.pointerDown(shiftCard, { pointerId: 2, clientX: 50, clientY: 50 });
      act(() => {
        vi.advanceTimersByTime(450);
      });
      expect(screen.getByText(/Elegí el día de destino/)).toBeInTheDocument();
      fireEvent.pointerUp(shiftCard, { pointerId: 2 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('paints multiple dates on Calendario and Registro without double-toggle or auto-save', async () => {
    const store = makeStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-12-01', start: '07:00', end: '19:00' });

    const onNavigate = vi.fn();
    const calView = render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={onNavigate} />
      </SunProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pintar días' }));
    const d10 = calView.container.querySelector('button[data-date="2026-12-10"]')!;
    const d11 = calView.container.querySelector('button[data-date="2026-12-11"]')!;
    const d12 = calView.container.querySelector('button[data-date="2026-12-12"]')!;

    fireEvent.pointerDown(d10, { pointerId: 2 });
    fireEvent.pointerEnter(d11);
    fireEvent.pointerEnter(d12);
    // Re-entering d10 during the same stroke must not toggle it off
    fireEvent.pointerEnter(d10);
    fireEvent.pointerUp(d12, { pointerId: 2 });

    expect(screen.getByText('3 días seleccionados')).toBeInTheDocument();
    expect(store.getSnapshot().guardias).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cargar en Nueva guardia' }));
    expect(onNavigate).toHaveBeenCalledWith('registro', {
      date: '2026-12-10',
      dates: ['2026-12-10', '2026-12-11', '2026-12-12'],
    });
    expect(store.getSnapshot().guardias).toHaveLength(1);
    calView.unmount();

    // RegistroScreen preserves initialDates and supports week-strip paint mode
    const regView = render(
      <SunProvider store={store} remote={null}>
        <RegistroScreen
          initialDate="2026-12-10"
          initialDates={['2026-12-10', '2026-12-11', '2026-12-12']}
          onNavigate={() => {}}
        />
      </SunProvider>,
    );
    expect(screen.getByTestId('selected-dates-count')).toHaveTextContent('3 seleccionadas');

    // Toggle Paint in RegistroScreen and paint Dec 9 (without losing Dec 10 on revisit)
    fireEvent.click(screen.getByRole('button', { name: 'Pintar' }));
    const regD09 = regView.container.querySelector('button[data-date="2026-12-09"]')!;
    const regD10 = regView.container.querySelector('button[data-date="2026-12-10"]')!;
    fireEvent.pointerDown(regD09, { pointerId: 5 });
    fireEvent.pointerEnter(regD10);
    fireEvent.pointerEnter(regD09);
    fireEvent.pointerUp(regD10, { pointerId: 5 });
    expect(screen.getByTestId('selected-dates-count')).toHaveTextContent('4 seleccionadas');
    expect(store.getSnapshot().guardias).toHaveLength(1);
  });
});
