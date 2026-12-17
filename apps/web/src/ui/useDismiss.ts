import { useEffect, type RefObject } from 'react';

/**
 * Closes a small popover (the period menus of Finanzas and Resumen) when the person taps
 * outside it or presses Escape, like the other Solsticio menus. Focus goes back to the
 * element that opened it only on Escape, so a tap elsewhere keeps its own target.
 */
export function useDismiss(
  open: boolean,
  close: () => void,
  container: RefObject<HTMLElement | null>,
  trigger?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const root = container.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
      trigger?.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close, container, trigger]);
}
