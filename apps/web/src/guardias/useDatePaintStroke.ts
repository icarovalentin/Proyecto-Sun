import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { IsoDate } from '@sun/core';
import type { PaintStroke } from './datePaint';

export interface DatePaintStrokeOptions {
  enabled: boolean;
  dateAttribute?: string;
  onStartStroke: (startDate: IsoDate, enteredDate: IsoDate) => PaintStroke;
  onExtendStroke: (stroke: PaintStroke, enteredDate: IsoDate) => PaintStroke;
  onFinishActiveStroke?: () => void;
}

/**
 * Coordinates drag-paint pointer strokes across a date grid/strip.
 * Listens globally for pointerup/pointercancel so releasing outside the grid ends the stroke cleanly.
 */
export function useDatePaintStroke({
  enabled,
  dateAttribute = 'data-date',
  onStartStroke,
  onExtendStroke,
  onFinishActiveStroke,
}: DatePaintStrokeOptions) {
  const strokeRef = useRef<{
    pointerId: number;
    startDate: IsoDate;
    active: boolean;
    stroke: PaintStroke | null;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const callbacksRef = useRef({ onStartStroke, onExtendStroke, onFinishActiveStroke });
  callbacksRef.current = { onStartStroke, onExtendStroke, onFinishActiveStroke };

  const finishStroke = (pointerId?: number) => {
    const current = strokeRef.current;
    if (!current) return;
    if (pointerId !== undefined && current.pointerId !== pointerId) return;
    const wasActive = current.active;
    strokeRef.current = null;
    if (wasActive) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
      callbacksRef.current.onFinishActiveStroke?.();
    }
  };

  useEffect(() => {
    if (!enabled) {
      strokeRef.current = null;
      return;
    }
    const handleWindowPointerEnd = (event: PointerEvent) => {
      finishStroke(event.pointerId);
    };
    window.addEventListener('pointerup', handleWindowPointerEnd);
    window.addEventListener('pointercancel', handleWindowPointerEnd);
    return () => {
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
    };
  }, [enabled]);

  const advance = (enteredDate: IsoDate) => {
    const current = strokeRef.current;
    if (!current) return;
    if (!current.active) {
      if (enteredDate === current.startDate) return;
      current.active = true;
      current.stroke = callbacksRef.current.onStartStroke(current.startDate, enteredDate);
      return;
    }
    if (!current.stroke) return;
    current.stroke = callbacksRef.current.onExtendStroke(current.stroke, enteredDate);
  };

  const isMouseButtonReleased = (event: ReactPointerEvent<HTMLElement>) =>
    event.pointerType === 'mouse' && (event.buttons & 1) === 0;

  return {
    startCell: (event: ReactPointerEvent<HTMLElement>, date: IsoDate) => {
      if (!enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
      strokeRef.current = {
        pointerId: event.pointerId,
        startDate: date,
        active: false,
        stroke: null,
      };
    },
    enterCell: (event: ReactPointerEvent<HTMLElement>, date: IsoDate) => {
      if (!enabled || !strokeRef.current) return;
      if (isMouseButtonReleased(event)) {
        finishStroke(strokeRef.current.pointerId);
        return;
      }
      advance(date);
    },
    moveContainer: (event: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || !strokeRef.current || typeof document === 'undefined') return;
      if (isMouseButtonReleased(event)) {
        finishStroke(strokeRef.current.pointerId);
        return;
      }
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const cell = hit?.closest<HTMLElement>(`[${dateAttribute}]`);
      const date = cell?.getAttribute(dateAttribute) as IsoDate | null;
      if (date) advance(date);
    },
    endContainer: (event: ReactPointerEvent<HTMLElement>) => {
      finishStroke(event.pointerId);
    },
    reset: () => {
      strokeRef.current = null;
    },
    shouldSuppressClick: () => suppressClickRef.current,
  };
}
