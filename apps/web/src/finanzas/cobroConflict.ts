import type { CobroConflict } from '@sun/data';

/** F3-4: which set-aside payments count is decided in @sun/data (liveCobroConflicts). */
export type { CobroConflict };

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
