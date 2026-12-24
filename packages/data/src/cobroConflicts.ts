import type { Cobro } from '@sun/core';
import type { SunDatabase, TrashItem } from './db';

/**
 * F3-4: the same batch was marked as paid on two devices without internet. The server keeps one
 * payment per batch; this device's other payment waits in the Papelera.
 */
export interface CobroConflict {
  seq: number;
  /** The batch's active payment. */
  kept: Cobro;
  /** The payment set aside, as it was on this device. */
  lost: Cobro;
  source: 'sync' | 'swap';
}

/**
 * The one rule for when a set-aside payment is a conflict, read only from what is stored, so the
 * order or the interruptions of a sync never change the answer:
 *
 * - Set aside by a sync: the stored copy of that payment is removed, and the batch's active payment
 *   already existed when it was removed (created at or before the removal). The server removes a
 *   replaced payment at the moment of the payment that wins, which by then exists; an unmark is
 *   followed, at most, by a payment created later. Editing the winning payment later changes its
 *   update time, not its creation, so a real conflict stays.
 * - Set aside by "Usar este cobro": while the payment the person chose is still active.
 *
 * Anything else, including a batch with no active payment, is not a conflict.
 */
export function liveCobroConflicts(
  trash: readonly TrashItem[],
  cobros: readonly Cobro[],
): CobroConflict[] {
  const found: CobroConflict[] = [];
  for (const item of trash) {
    if (item.entity !== 'cobros' || item.seq === undefined) continue;
    const lost = item.record as Cobro;
    let kept: Cobro | undefined;
    if (item.source === 'swap') {
      kept = cobros.find((c) => c.id === item.keptId && !c.deletedAt);
    } else if (item.source === 'sync') {
      const stored = cobros.find((c) => c.id === lost.id);
      const removedAt = stored?.deletedAt ? Date.parse(stored.deletedAt) : Number.NaN;
      if (!Number.isNaN(removedAt)) {
        kept = cobros.find(
          (c) =>
            !c.deletedAt &&
            c.id !== lost.id &&
            c.institutionId === lost.institutionId &&
            c.period === lost.period &&
            Date.parse(c.createdAt) <= removedAt,
        );
      }
    }
    if (kept) found.push({ seq: item.seq, kept, lost, source: item.source as 'sync' | 'swap' });
  }
  return found.sort((a, b) => b.seq - a.seq);
}

/** Removes from the trash every set-aside payment that the rule above no longer counts. */
export async function pruneCobroConflicts(db: SunDatabase): Promise<void> {
  await db.transaction('rw', [db.trash, db.cobros], async () => {
    const items = await db.trash.where('entity').equals('cobros').toArray();
    if (!items.length) return;
    const live = new Set(liveCobroConflicts(items, await db.cobros.toArray()).map((c) => c.seq));
    for (const item of items) {
      if (item.seq !== undefined && !live.has(item.seq)) await db.trash.delete(item.seq);
    }
  });
}
