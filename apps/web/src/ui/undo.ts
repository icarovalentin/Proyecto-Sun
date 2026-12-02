import type { Guardia } from '@sun/core';

/**
 * Hands a just-deleted guardia from the screen that deleted it to the Calendario, which shows
 * the "Deshacer" toast (refs 26 and 29). In-memory only: a reload drops the offer.
 */
let deleted: Guardia | null = null;

export function offerUndoDelete(g: Guardia): void {
  deleted = g;
}

export function takeUndoDelete(): Guardia | null {
  const g = deleted;
  deleted = null;
  return g;
}
