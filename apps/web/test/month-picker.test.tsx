// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createTranslator } from '@sun/i18n';
import { MonthPicker } from '../src/calendar/MonthPicker';
import { nextPeriod, prevPeriod } from '../src/calendar/calendarModel';
import type { Period } from '@sun/core';
import 'fake-indexeddb/auto';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { SunProvider } from '../src/data/SunContext';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';

afterEach(cleanup);
it('allows keyboard-accessible month selection across years and retains focus', () => {
  const t = createTranslator('PY');
  function Fixture() {
    const [period, setPeriod] = useState<Period>('2026-12');
    const month = t.date(`${period}-01`, { month: 'long' });
    return (
      <MonthPicker
        month={month}
        period={period}
        year={period.slice(0, 4)}
        t={t}
        previous={() => setPeriod(prevPeriod(period))}
        next={() => setPeriod(nextPeriod(period))}
      />
    );
  }
  render(<Fixture />);
  const picker = screen.getByRole('combobox', { name: /2026.*cambiar mes/i });
  picker.focus();
  fireEvent.change(picker, { target: { value: '2027-01' } });
  expect(picker).toHaveFocus();
  expect(picker).toHaveAccessibleName(/2027.*cambiar mes/i);
  expect(screen.getByRole('status')).toHaveTextContent(/2027/);
  fireEvent.change(picker, { target: { value: '2026-12' } });
  expect(picker).toHaveAccessibleName(/2026.*cambiar mes/i);
});

it('keeps month control focused when the empty screen changes to a calendar', async () => {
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
    const picker = screen.getByRole('combobox', { name: /2026.*cambiar mes/i });
    picker.focus();
    fireEvent.change(picker, { target: { value: '2027-01' } });
    expect(screen.getByRole('combobox', { name: /2027.*cambiar mes/i })).toHaveFocus();
    expect(screen.getByRole('grid', { name: /2027/ })).toBeInTheDocument();
  } finally {
    cleanup();
    await db.delete();
  }
});
