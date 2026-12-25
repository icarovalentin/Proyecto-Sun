import { Capacitor } from '@capacitor/core';

/** A PDF that is ready on a computer, waiting for what to do with it. */
export interface ReadyPdf {
  blob: Blob;
  name: string;
  url: string;
}

let ready: ReadyPdf | null = null;
const listeners = new Set<() => void>();

function set(next: ReadyPdf | null): void {
  ready = next;
  listeners.forEach((listener) => listener());
}

export const readyPdf = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: () => ready,
  /** The URL is not revoked: a tab opened with it still needs it to save the file. */
  show: (blob: Blob, name: string) => set({ blob, name, url: URL.createObjectURL(blob) }),
  close: () => set(null),
};

/**
 * A mouse, not the width: the window of a computer can be as narrow as a phone. Phones keep their
 * own share sheet, which there is the way to save, open and print.
 */
export function isComputer(): boolean {
  return (
    Capacitor.getPlatform() === 'web' &&
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false)
  );
}
