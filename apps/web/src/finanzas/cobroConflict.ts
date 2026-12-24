import type { Cobro } from '@sun/core';
import type { TrashItem } from '@sun/data';

/**
 * F3-4: the same batch was marked as paid on two devices without internet. The server keeps one
 * payment per batch (the newest); the other device's payment waits in the Papelera.
 */
export interface CobroConflict {
  seq: number;
  /** The payment that is active now. */
  kept: Cobro;
  /** The payment set aside, as it was on this device. */
  lost: Cobro;
  source: 'sync' | 'swap';
}

/**
 * Payments set aside while another payment of the same batch is active. A payment unmarked on
 * another device leaves no active payment, so it is not a conflict and shows nothing.
 */
export function cobroConflicts(
  trash: readonly TrashItem[],
  cobros: readonly Cobro[],
): CobroConflict[] {
  const found: CobroConflict[] = [];
  for (const item of trash) {
    if (item.entity !== 'cobros' || item.seq === undefined) continue;
    if (item.source !== 'sync' && item.source !== 'swap') continue;
    const lost = item.record as Cobro;
    // The payment that took its place; older items name none, so any active one of the batch.
    const kept = cobros.find((c) =>
      item.keptId
        ? c.id === item.keptId && !c.deletedAt
        : !c.deletedAt &&
          c.id !== lost.id &&
          c.institutionId === lost.institutionId &&
          c.period === lost.period,
    );
    if (kept) found.push({ seq: item.seq, kept, lost, source: item.source });
  }
  return found.sort((a, b) => b.seq - a.seq);
}

const KEY_PREFIX = 'sun:cobro-conflict-seen:';

function readSeen(owner: string): number {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + owner);
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? value : -1;
  } catch {
    return -1;
  }
}

/** The newest payment set aside by a sync that this owner has not been told about yet. */
export function unseenCobroConflict(
  conflicts: readonly CobroConflict[],
  owner: string,
): CobroConflict | null {
  const seen = readSeen(owner);
  return conflicts.find((c) => c.source === 'sync' && c.seq > seen) ?? null;
}

/** Remembers that this owner saw every payment conflict up to `seq`, so the notice shows once. */
export function markCobroConflictSeen(owner: string, seq: number): void {
  if (seq <= readSeen(owner)) return;
  try {
    window.localStorage.setItem(KEY_PREFIX + owner, String(seq));
  } catch {
    // Without storage the notice can show again next time; nothing else depends on it.
  }
}
