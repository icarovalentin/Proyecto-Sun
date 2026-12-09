import { describe, expect, it, vi, afterEach } from 'vitest';
import type { Guardia } from '@sun/core';
import { UNDO_WINDOW_MS } from '@sun/data';
import {
  offerUndoDelete,
  takeUndoDelete,
  sameDeletedGuardia,
  sameMovedGuardia,
  discardOtherOwnersUndo,
  type UndoDeleteOffer,
} from '../src/ui/undo';
const before = { id: 'fake-shift', note: 'original', updatedAt: 't1', deletedAt: null } as Guardia;
const tombstone = { ...before, updatedAt: 't2', deletedAt: 't2' } as Guardia;
const offer = (): UndoDeleteOffer => ({
  before,
  deleted: tombstone,
  expiresAt: Date.now() + UNDO_WINDOW_MS,
});
afterEach(() => vi.useRealTimers());
describe('undo handoff identity isolation', () => {
  it('delivers an unexpired offer once to its owner', () => {
    const item = offer();
    offerUndoDelete(item, 'A');
    expect(takeUndoDelete('A')).toBe(item);
    expect(takeUndoDelete('A')).toBeNull();
  });
  it('discards offers when accounts change', () => {
    offerUndoDelete(offer(), 'A');
    discardOtherOwnersUndo('B');
    expect(takeUndoDelete('A')).toBeNull();
    offerUndoDelete(offer(), 'A');
    expect(takeUndoDelete('B')).toBeNull();
  });
  it('honors the original absolute deadline even if handoff was delayed', () => {
    vi.useFakeTimers();
    const item = offer();
    offerUndoDelete(item, 'A');
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(takeUndoDelete('A')).toBeNull();
  });
  it('requires exact tombstone and full moved record, including metadata', () => {
    const item = offer();
    expect(sameDeletedGuardia(tombstone, item)).toBe(true);
    expect(sameDeletedGuardia({ ...tombstone, updatedAt: 't3' }, item)).toBe(false);
    expect(sameMovedGuardia(before, { ...before })).toBe(true);
    expect(sameMovedGuardia({ ...before, note: 'other' }, before)).toBe(false);
  });
});
