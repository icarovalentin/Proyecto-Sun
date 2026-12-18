import type { Amount, IsoDate } from './types';
import type { Cobro } from './schema';

export type PartialPaymentStatus = 'pendiente' | 'atrasado' | 'parcial' | 'cobrado';

export interface PaymentSummary {
  totalReceived: Amount;
  remaining: Amount;
  status: PartialPaymentStatus;
  percentage: number;
  payments: readonly Cobro[];
}

/** Computes payment progress. A legacy null amount represents the full batch total. */
export function summarizePayments(
  total: Amount,
  payments: readonly Cobro[],
  overdue = false,
): PaymentSummary {
  if (!Number.isSafeInteger(total) || total < 0)
    throw new Error('total must be a non-negative integer');
  const live = payments.filter((payment) => !payment.deletedAt);
  const totalReceived = Math.min(
    total,
    live.reduce((sum, payment) => sum + (payment.amountReceived ?? total), 0),
  );
  const remaining = Math.max(0, total - totalReceived);
  const status: PartialPaymentStatus =
    totalReceived >= total
      ? 'cobrado'
      : totalReceived > 0
        ? 'parcial'
        : overdue
          ? 'atrasado'
          : 'pendiente';
  return {
    totalReceived,
    remaining,
    status,
    percentage: total === 0 ? 100 : Math.round((totalReceived / total) * 100),
    payments: live,
  };
}

/** Civil-date ordering for payment history, independent of machine timezone. */
export function sortPayments(payments: readonly Cobro[]): Cobro[] {
  return [...payments].sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.id.localeCompare(b.id));
}

export function isPaymentDate(value: string): value is IsoDate {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
