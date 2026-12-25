// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the last day sheet within a 200% scaled viewport and returns focus from Cerrar', async () => {
  vi.stubGlobal('innerHeight', 568);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.getAttribute('role') === 'dialog' ? 160 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return {
      x: 0,
      y: 0,
      left: 0,
      right: this.getAttribute('role') === 'dialog' ? 320 : 0,
      width: this.getAttribute('role') === 'dialog' ? 320 : 0,
      top: 0,
      bottom: 0,
      height: 0,
      toJSON: () => ({}),
    };
  });
  const db = new SunDatabase(`zoom-sheet-${crypto.randomUUID()}`);
  const store = new SunStore({
    db,
    nativeBridge: null,
    nowDate: () => new Date('2026-12-03T12:00:00Z'),
  });
  await store.refresh();
  try {
    const inst = await store.saveInstitution({
      name: 'Ficticia',
      color: '#316EE9',
      rates: {
        diurna: { semana: 100, finde: null, feriado: null },
        nocturna: { semana: 200, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-12-31', start: '07:00', end: '19:00' });
    const view = render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={() => {}} />
      </SunProvider>,
    );
    const day = view.container.querySelector<HTMLButtonElement>('button[data-date="2026-12-31"]')!;
    day.focus();
    fireEvent.click(day);
    const dialog = screen.getByRole('dialog');
    // As tall as what it shows, never more than the visible half-size screen.
    expect(dialog.style.height).toBe('');
    expect(dialog.style.maxHeight).toContain('284px');
    expect(dialog).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(day).toHaveFocus();
  } finally {
    cleanup();
    await db.delete();
  }
});
