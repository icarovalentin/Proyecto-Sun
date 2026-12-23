import { sumAmounts } from './money';
import type { Cobro, Guardia, Institution, Pago } from './schema';
import { guardiaTipo } from './guardias';
import { daysBetween, makeDate, periodOf } from './time';
import type { Amount, GuardiaTipo, IsoDate, Period } from './types';

export type BatchStatus = 'pendiente' | 'atrasado' | 'cobrado';

/** Lote: institution + month. Computed from guardias, never stored (R8). */
export interface Batch {
  key: string;
  institutionId: string;
  period: Period;
  guardias: Guardia[];
  count: number;
  hours: number;
  total: Amount;
  cobro: Cobro | null;
  /** What was received: the cobro's amount, or the total when it was not entered. */
  received: Amount | null;
  /** V2-3: live partial payments of this batch, oldest first. */
  pagos: Pago[];
  /** V2-3: sum of `pagos`; while not cobrado, what is left is `total - paidSoFar`. */
  paidSoFar: Amount;
  dueDate: IsoDate;
  status: BatchStatus;
  /** > 0 only when atrasado. */
  daysOverdue: number;
  /** ≥ 0 only when pendiente (0 = vence hoy). */
  daysUntilDue: number;
}

export function batchKey(institutionId: string, period: Period): string {
  return `${institutionId}|${period}`;
}

/** R9: the institution's pay day (1–28) of the month after the period. */
export function dueDate(period: Period, diaPago: number): IsoDate {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  return makeDate(y, m + 1, diaPago);
}

export function findCobro(
  cobros: readonly Cobro[],
  institutionId: string,
  period: Period,
): Cobro | null {
  return (
    cobros.find((c) => !c.deletedAt && c.institutionId === institutionId && c.period === period) ??
    null
  );
}

/** R12: a batch with a cobro is locked. */
export function isLocked(cobros: readonly Cobro[], institutionId: string, period: Period): boolean {
  return findCobro(cobros, institutionId, period) !== null;
}

export function isGuardiaLocked(
  guardia: Pick<Guardia, 'institutionId' | 'date'>,
  cobros: readonly Cobro[],
): boolean {
  return isLocked(cobros, guardia.institutionId, periodOf(guardia.date));
}

/** Moving a guardia needs both the source and the target batch unlocked. */
export function canMoveGuardia(
  guardia: Pick<Guardia, 'institutionId' | 'date'>,
  target: { institutionId?: string; date: IsoDate },
  cobros: readonly Cobro[],
): boolean {
  const to = { institutionId: target.institutionId ?? guardia.institutionId, date: target.date };
  return !isGuardiaLocked(guardia, cobros) && !isGuardiaLocked(to, cobros);
}

/** V2-3: live partial payments of one batch, oldest first. */
export function findPagos(pagos: readonly Pago[], institutionId: string, period: Period): Pago[] {
  return pagos
    .filter((p) => !p.deletedAt && p.institutionId === institutionId && p.period === period)
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.createdAt.localeCompare(b.createdAt));
}

export interface BuildBatchesInput {
  guardias: readonly Guardia[];
  cobros: readonly Cobro[];
  /** V2-3 partial payments; optional so older callers keep working. */
  pagos?: readonly Pago[];
  institutions: readonly Pick<Institution, 'id' | 'diaPago'>[];
  today: IsoDate;
}

const DEFAULT_DIA_PAGO = 5;

/** R8–R10: groups live guardias by institution + month, with due date and status. */
export function buildBatches({
  guardias,
  cobros,
  pagos = [],
  institutions,
  today,
}: BuildBatchesInput): Batch[] {
  const diaPago = new Map(institutions.map((i) => [i.id, i.diaPago]));
  const groups = new Map<string, Guardia[]>();
  for (const g of guardias) {
    if (g.deletedAt) continue;
    const key = batchKey(g.institutionId, periodOf(g.date));
    const list = groups.get(key);
    if (list) list.push(g);
    else groups.set(key, [g]);
  }
  const batches: Batch[] = [];
  for (const [key, list] of groups) {
    const first = list[0]!;
    const institutionId = first.institutionId;
    const period = periodOf(first.date);
    list.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    const total = sumAmounts(list.map((g) => g.amount));
    const cobro = findCobro(cobros, institutionId, period);
    const batchPagos = findPagos(pagos, institutionId, period);
    const due = dueDate(period, diaPago.get(institutionId) ?? DEFAULT_DIA_PAGO);
    const late = daysBetween(due, today);
    const status: BatchStatus = cobro ? 'cobrado' : late > 0 ? 'atrasado' : 'pendiente';
    batches.push({
      key,
      institutionId,
      period,
      guardias: list,
      count: list.length,
      hours: list.reduce((h, g) => h + g.hours, 0),
      total,
      cobro,
      received: cobro ? (cobro.amountReceived ?? total) : null,
      pagos: batchPagos,
      paidSoFar: sumAmounts(batchPagos.map((p) => p.amount)),
      dueDate: due,
      status,
      daysOverdue: status === 'atrasado' ? late : 0,
      daysUntilDue: status === 'pendiente' ? Math.abs(late) : 0,
    });
  }
  return batches.sort(
    (a, b) => b.period.localeCompare(a.period) || a.institutionId.localeCompare(b.institutionId),
  );
}

/** What is still owed on a batch: nothing once cobrado, else the total minus partial payments. */
export function batchRemaining(batch: Pick<Batch, 'status' | 'total' | 'paidSoFar'>): Amount {
  if (batch.status === 'cobrado') return 0;
  return Math.max(0, batch.total - (batch.paidSoFar ?? 0));
}

/** "Te deben": what is left on every batch not yet received. */
export function totalDebt(batches: readonly Batch[]): Amount {
  return sumAmounts(batches.filter((b) => b.status !== 'cobrado').map(batchRemaining));
}

/** Overdue part of the debt. */
export function overdueDebt(batches: readonly Batch[]): Amount {
  return sumAmounts(batches.filter((b) => b.status === 'atrasado').map(batchRemaining));
}

/** Guardias esporádicas split by tipo, for the Finanzas dashboard (spec: regular + coberturas = total). */
export interface TotalsByTipo {
  regular: Amount;
  esporadica: Amount;
  cobertura: Amount;
}

export function zeroTotalsByTipo(): TotalsByTipo {
  return { regular: 0, esporadica: 0, cobertura: 0 };
}

/** Sums the `amount` of live guardias by tipo. `esporadica` counts one-off shifts, `cobertura` replacements. */
export function totalsByTipo(
  guardias: readonly Pick<Guardia, 'tipo' | 'amount' | 'deletedAt'>[],
): TotalsByTipo {
  const out = zeroTotalsByTipo();
  for (const g of guardias) {
    if (g.deletedAt) continue;
    out[guardiaTipo(g)] += g.amount;
  }
  return out;
}

/** Counts live guardias by tipo. */
export function countByTipo(
  guardias: readonly Pick<Guardia, 'tipo' | 'deletedAt'>[],
): Record<GuardiaTipo, number> {
  const out: Record<GuardiaTipo, number> = { regular: 0, esporadica: 0, cobertura: 0 };
  for (const g of guardias) {
    if (g.deletedAt) continue;
    out[guardiaTipo(g)] += 1;
  }
  return out;
}

/** Filters for the dashboard toggle: `false` keeps only regular shifts, `true` shows everything. */
export function filterGuardiasByTipo<T extends Pick<Guardia, 'tipo' | 'deletedAt'>>(
  guardias: readonly T[],
  showCoberturas: boolean,
): T[] {
  if (showCoberturas) return guardias.filter((g) => !g.deletedAt);
  return guardias.filter((g) => !g.deletedAt && guardiaTipo(g) === 'regular');
}
