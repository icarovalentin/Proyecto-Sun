// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createTranslator } from '@sun/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillingAlertBanner } from '../src/finanzas/BillingAlertBanner';

const t = createTranslator('PY');
afterEach(cleanup);

const day = {
  batchKey: 'clinic|2026-11',
  institutionId: 'clinic',
  period: '2026-11',
  total: 1_250_000,
  dueDate: '2026-12-17',
  kind: 'dueSoon',
  days: 0,
} as const;
const late = {
  ...day,
  batchKey: 'clinic|2026-10',
  period: '2026-10',
  dueDate: '2026-11-17',
  kind: 'overdue',
  days: 30,
} as const;

function renderBanner(overrides: Partial<React.ComponentProps<typeof BillingAlertBanner>> = {}) {
  const onOpenBatch = vi.fn();
  const onViewBilling = vi.fn();
  const result = render(
    <BillingAlertBanner
      t={t}
      notices={[]}
      institutionName={() => 'Clínica Ficticia'}
      onOpenBatch={onOpenBatch}
      onViewBilling={onViewBilling}
      {...overrides}
    />,
  );
  return { ...result, onOpenBatch, onViewBilling };
}

describe('BillingAlertBanner', () => {
  it('leaves no layout space when there are no alerts', () => {
    const { container } = renderBanner();
    expect(container).toBeEmptyDOMElement();
  });

  it('announces a batch due today and opens the batch', () => {
    const { onOpenBatch } = renderBanner({ notices: [day] });
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('status')).toHaveTextContent('1 lote vence hoy');
    expect(screen.getByRole('status').textContent).toContain(t.money(day.total));
    fireEvent.click(screen.getByRole('button', { name: 'Ver lote' }));
    expect(onOpenBatch).toHaveBeenCalledWith(day.batchKey);
  });

  it('shows overdue before due-soon, with independent actions in Finanzas', () => {
    const { onOpenBatch, onViewBilling } = renderBanner({
      notices: [late, day, { ...day, batchKey: 'other|2026-11', institutionId: 'other' }],
    });
    const urgent = screen.getByRole('alert');
    const upcoming = screen.getByRole('status');
    expect(urgent.compareDocumentPosition(upcoming)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(upcoming).toHaveTextContent('2 lotes por vencer');
    fireEvent.click(screen.getByRole('button', { name: 'Reclamar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver cobros' }));
    expect(onOpenBatch).toHaveBeenCalledOnce();
    expect(onOpenBatch).toHaveBeenCalledWith(late.batchKey);
    expect(onViewBilling).toHaveBeenCalledOnce();
  });

  it('combines both states and opens Finanzas from the compact banner', () => {
    const { onOpenBatch, onViewBilling } = renderBanner({
      compact: true,
      notices: [late, day],
    });
    expect(screen.getByRole('alert')).toHaveTextContent('+ 1 lote por vencer');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver cobros' }));
    expect(onViewBilling).toHaveBeenCalledOnce();
    expect(onOpenBatch).not.toHaveBeenCalled();
  });

  it('shows the institution and period in a desktop alert and opens a single overdue batch', () => {
    const { onOpenBatch } = renderBanner({
      desktop: true,
      compact: true,
      notices: [late],
    });
    const urgent = screen.getByRole('alert');
    expect(urgent).toHaveTextContent('1 lote vencido hace 30 días');
    expect(urgent).toHaveTextContent('Clínica Ficticia (octubre)');
    fireEvent.click(screen.getByRole('button', { name: 'Ver lote' }));
    expect(onOpenBatch).toHaveBeenCalledWith(late.batchKey);
  });

  it.each([
    ['pt-BR', '1 lote vence em 2 dias', 'Ver lote'],
    ['en', '1 batch is due in 2 days', 'Open batch'],
  ] as const)('localizes day counts and actions in %s', (locale, message, action) => {
    renderBanner({
      t: createTranslator('PY', locale),
      notices: [{ ...day, days: 2 }],
    });
    expect(screen.getByRole('status')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: action })).toBeInTheDocument();
  });
});
