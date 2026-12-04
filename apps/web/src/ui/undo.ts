import type { Guardia } from '@sun/core';
import { sameStoredValue } from '@sun/data';

export type UndoDeleteOffer = { before: Guardia; deleted: Guardia; expiresAt: number };
export function sameDeletedGuardia(current: Guardia, offer: UndoDeleteOffer): boolean {
  return Date.now() < offer.expiresAt && sameStoredValue(current, offer.deleted);
}
export function sameMovedGuardia(current: Guardia, after: Guardia): boolean {
  return sameStoredValue(current, after);
}
let deleted: { offer: UndoDeleteOffer; owner: string } | null = null;
export function offerUndoDelete(offer: UndoDeleteOffer, owner: string): void {
  deleted = { offer, owner };
}
export function takeUndoDelete(owner: string): UndoDeleteOffer | null {
  const offer =
    deleted?.owner === owner && Date.now() < deleted.offer.expiresAt ? deleted.offer : null;
  deleted = null;
  return offer;
}
export function discardOtherOwnersUndo(owner: string): void {
  if (deleted && deleted.owner !== owner) deleted = null;
}
