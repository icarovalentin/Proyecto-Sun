// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@sun/i18n';
import { RecurrenceSheet, type RecurrenceDraft } from '../src/guardias/RecurrenceSheet';

afterEach(cleanup);

const draft: RecurrenceDraft = {
  frequency: 'weekly',
  intervalWeeks: 3,
  weekdays: [2],
  endMode: 'count',
  count: 4,
  until: '2027-01-31',
  skipOccupied: true,
};

function showSheet(overrides: Partial<React.ComponentProps<typeof RecurrenceSheet>> = {}) {
  const onChange = vi.fn();
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(
    <RecurrenceSheet
      t={createTranslator('PY')}
      startDate="2027-01-05"
      shift="Nocturna 19:00–07:00"
      draft={draft}
      preview={{ entries: [], applicableCount: 0 }}
      onChange={onChange}
      onApply={onApply}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { onChange, onApply, onClose };
}

describe('RecurrenceSheet preparation', () => {
  it('keeps the last weekday selected and emits the next frequency and count', () => {
    const { onChange, onClose } = showSheet();
    expect(screen.getByRole('dialog', { name: 'Repetir guardia' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'martes' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'jueves' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...draft, weekdays: [2, 4] });
    fireEvent.click(screen.getByRole('radio', { name: 'Mensual' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...draft, frequency: 'monthly' });
    fireEvent.click(screen.getByRole('button', { name: '8' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...draft, count: 8 });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers interval and end-date controls while keeping the start-date minimum', () => {
    const { onChange } = showSheet({
      draft: { ...draft, frequency: 'custom_weeks', endMode: 'until' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Intervalo' }), {
      target: { value: '8' },
    });
    expect(onChange).toHaveBeenLastCalledWith({
      ...draft,
      frequency: 'custom_weeks',
      endMode: 'until',
      intervalWeeks: 8,
    });
    const end = screen.getByLabelText('Hasta fecha', { selector: 'input[type="date"]' });
    expect(end).toHaveAttribute('min', '2027-01-05');
    fireEvent.change(end, { target: { value: '2027-02-01' } });
    expect(onChange).toHaveBeenLastCalledWith({
      ...draft,
      frequency: 'custom_weeks',
      endMode: 'until',
      until: '2027-02-01',
    });
  });

  it('renders supplied preview flags and only applies when dates are available', () => {
    const { onApply, onChange } = showSheet({
      preview: {
        entries: [
          { date: '2027-01-05', locked: true, occupied: false, holiday: false },
          { date: '2027-01-12', locked: false, occupied: true, holiday: false },
          { date: '2027-01-19', locked: false, occupied: false, holiday: true },
        ],
        applicableCount: 1,
      },
    });
    expect(screen.getByText('Cobrado', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Ocupada', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Feriado', { exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Omitir fechas ocupadas' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...draft, skipOccupied: false });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar serie (1)' }));
    expect(onApply).toHaveBeenCalledOnce();
  });

  it('announces the empty result and disables apply', () => {
    showSheet();
    expect(screen.getByRole('alert')).toHaveTextContent('No quedan fechas disponibles');
    expect(screen.getByRole('button', { name: 'Aplicar serie (0)' })).toBeDisabled();
  });
});
