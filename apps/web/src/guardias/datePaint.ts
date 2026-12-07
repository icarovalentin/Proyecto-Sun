import type { IsoDate } from '@sun/core';
import { toggleDateSelection } from './registroModel';

export interface PaintStroke {
  readonly mode: 'select' | 'deselect';
  readonly visited: ReadonlySet<IsoDate>;
}

/** Starts a drag-paint stroke using the initial cell's opposite selection state. */
export function beginPaintStroke(
  selected: readonly IsoDate[],
  date: IsoDate,
): { selected: IsoDate[]; stroke: PaintStroke } {
  const mode = selected.includes(date) ? 'deselect' : 'select';
  return {
    selected: toggleDateSelection(selected, date),
    stroke: { mode, visited: new Set([date]) },
  };
}

/** Applies a paint stroke to a newly entered cell while preventing double-toggle per stroke. */
export function extendPaintStroke(
  selected: readonly IsoDate[],
  stroke: PaintStroke,
  date: IsoDate,
): { selected: IsoDate[]; stroke: PaintStroke; changed: boolean } {
  if (stroke.visited.has(date)) {
    return { selected: [...selected], stroke, changed: false };
  }
  const visited = new Set(stroke.visited);
  visited.add(date);
  const nextStroke: PaintStroke = { mode: stroke.mode, visited };
  const isSelected = selected.includes(date);
  const shouldToggle =
    (stroke.mode === 'select' && !isSelected) || (stroke.mode === 'deselect' && isSelected);
  if (!shouldToggle) {
    return { selected: [...selected], stroke: nextStroke, changed: false };
  }
  return {
    selected: toggleDateSelection(selected, date),
    stroke: nextStroke,
    changed: true,
  };
}
