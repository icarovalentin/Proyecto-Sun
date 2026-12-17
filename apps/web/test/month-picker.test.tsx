// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createTranslator } from '@sun/i18n';
import { MonthPicker } from '../src/calendar/MonthPicker';
import type { Period } from '@sun/core';
import 'fake-indexeddb/auto';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { SunProvider } from '../src/data/SunContext';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
});
afterEach(cleanup);
it('selects any month and year and cancels without changing the calendar', async () => {
  const t = createTranslator('PY');
  function Fixture() {
    const [period, setPeriod] = useState<Period>('2026-12');
    return (
      <MonthPicker
        month={t.date(`${period}-01`, { month: 'long' })}
        period={period}
        year={period.slice(0, 4)}
        t={t}
        onSelect={setPeriod}
      />
    );
  }
  render(<Fixture />);
  fireEvent.click(screen.getByRole('button', { name: /2026.*cambiar mes/i }));
  fireEvent.click(screen.getByRole('button', { name: /^julio$/i }));
  fireEvent.change(screen.getByLabelText(/^año$/i), { target: { value: '2035' } });
  fireEvent.click(screen.getByRole('button', { name: /cancelar/i }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /2026.*cambiar mes/i })).toHaveFocus(),
  );
  fireEvent.click(screen.getByRole('button', { name: /2026.*cambiar mes/i }));
  fireEvent.click(screen.getByRole('button', { name: /^julio$/i }));
  fireEvent.change(screen.getByLabelText(/^año$/i), { target: { value: '2035' } });
  fireEvent.click(screen.getByRole('button', { name: /ver mes/i }));
  expect(screen.getByRole('button', { name: /2035.*cambiar mes/i })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(/2035/);
});
it('uses month names, steps the year with the arrows and marks the chosen month', () => {
  const t = createTranslator('PY');
  function Fixture() {
    const [period, setPeriod] = useState<Period>('2026-12');
    return (
      <MonthPicker
        month={t.date(`${period}-01`, { month: 'long' })}
        period={period}
        year={period.slice(0, 4)}
        t={t}
        onSelect={setPeriod}
      />
    );
  }
  render(<Fixture />);
  fireEvent.click(screen.getByRole('button', { name: /2026.*cambiar mes/i }));
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('spinbutton')).toBeNull();
  expect(screen.getByRole('button', { name: /^diciembre$/i })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: /año siguiente/i }));
  expect(screen.getByLabelText(/^año$/i)).toHaveValue('2027');
  fireEvent.click(screen.getByRole('button', { name: /año anterior/i }));
  fireEvent.click(screen.getByRole('button', { name: /año anterior/i }));
  expect(screen.getByLabelText(/^año$/i)).toHaveValue('2025');
  fireEvent.click(screen.getByRole('button', { name: /^marzo$/i }));
  expect(screen.getByRole('button', { name: /^marzo$/i })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: /^diciembre$/i })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  fireEvent.click(screen.getByRole('button', { name: /ver mes/i }));
  expect(screen.getByRole('button', { name: /2025.*cambiar mes/i })).toBeInTheDocument();
});
it('restores focus when selecting a month changes empty view to grid', async () => {
  const db = new SunDatabase(`calendar-picker-${crypto.randomUUID()}`);
  const store = new SunStore({
    db,
    nowDate: () => new Date('2026-12-02T12:00:00Z'),
    nativeBridge: null,
  });
  await store.refresh();
  try {
    render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen onNavigate={() => {}} />
      </SunProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /2026.*cambiar mes/i }));
    fireEvent.click(screen.getByRole('button', { name: /^enero$/i }));
    fireEvent.change(screen.getByLabelText(/^año$/i), { target: { value: '2027' } });
    fireEvent.click(screen.getByRole('button', { name: /ver mes/i }));
    expect(screen.getByRole('button', { name: /2027.*cambiar mes/i })).toHaveFocus();
    expect(screen.getByRole('grid', { name: /2027/i })).toBeInTheDocument();
  } finally {
    cleanup();
    await db.delete();
  }
});
it('orders brand, month picker heading, and single year in the mobile calendar header', async () => {
  const db = new SunDatabase(`calendar-header-order-${crypto.randomUUID()}`);
  const store = new SunStore({
    db,
    nowDate: () => new Date('2026-12-02T12:00:00Z'),
    nativeBridge: null,
  });
  await store.refresh();
  try {
    const { container } = render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={() => {}} />
      </SunProvider>,
    );
    const titleRow = container.querySelector('.sol-cal-title-row');
    expect(titleRow).not.toBeNull();
    const children = [...titleRow!.children];
    expect(children).toHaveLength(3);
    expect(children[0]).toHaveClass('sol-brand-inline');
    expect(children[1]?.tagName).toBe('H1');
    expect(children[1]?.querySelector('button.sol-cal-month-picker')).toBeInTheDocument();
    expect(children[2]).toHaveClass('sol-cal-year');
    expect(children[2]).toHaveTextContent('2026');
    expect(container.querySelectorAll('.sol-cal-year')).toHaveLength(1);
  } finally {
    cleanup();
    await db.delete();
  }
});
