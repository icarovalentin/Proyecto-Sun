import type { Guardia } from '@sun/core';
import type { TrashItem } from '@sun/data';

/** Ref 52: a guardia edited on two devices; the newest stayed and the other went to the Papelera. */
export type ConflictNotice = { seq: number; lost: Guardia };

const KEY_PREFIX = 'sun:conflict-notice-seen:';

function readSeen(owner: string): number {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + owner);
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? value : -1;
  } catch {
    return -1;
  }
}

/** The newest guardia conflict this owner has not been told about yet, or null. */
export function unseenGuardiaConflict(
  conflicts: readonly TrashItem[],
  owner: string,
): ConflictNotice | null {
  const seen = readSeen(owner);
  let newest: ConflictNotice | null = null;
  for (const item of conflicts) {
    // Only versions that lost to another device; a backup import also archives what it replaced.
    if (item.entity !== 'guardias' || item.source !== 'sync') continue;
    if (item.seq === undefined || item.seq <= seen) continue;
    if (!newest || item.seq > newest.seq) newest = { seq: item.seq, lost: item.record as Guardia };
  }
  return newest;
}

/** Remembers that this owner saw every conflict up to `seq`, so the notice shows once. */
export function markConflictSeen(owner: string, seq: number): void {
  if (seq <= readSeen(owner)) return;
  try {
    window.localStorage.setItem(KEY_PREFIX + owner, String(seq));
  } catch {
    // Without storage the notice can show again next time; nothing else depends on it.
  }
}
