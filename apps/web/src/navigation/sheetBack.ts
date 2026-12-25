import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';

declare global {
  interface Window {
    /** Called by MainActivity.java when the Android back button is pressed. */
    sunHandleBack?: () => boolean;
  }
}

type BackHandler = () => boolean;
type OpenSheet = { handler: { current: BackHandler }; depth: number | null };

/**
 * Open sheets, the top one last. In the Android app the back button asks `handleBack` first, so
 * sheets add no history entry there. On the web the browser's back button (and Android's, in
 * Chrome) goes through history, so each open sheet adds one entry for the same page: going back
 * closes the top sheet and stays on the page, like in the app (Questão, 24/12: with "Exportar
 * planilla" open, back left Ajustes for the calendar).
 */
const openSheets: OpenSheet[] = [];
/** Our own steps back, taken when a sheet closes by its own buttons, to drop its entry. */
let ownPops = 0;
let listening = false;

const usesWebHistory = () =>
  typeof window !== 'undefined' &&
  typeof window.history?.pushState === 'function' &&
  !Capacitor.isNativePlatform();

function entryDepth(): number {
  const depth = (window.history.state as { sunSheet?: unknown } | null)?.sunSheet;
  return typeof depth === 'number' ? depth : 0;
}

function onPopState() {
  if (ownPops > 0) {
    ownPops--;
    return;
  }
  const depth = entryDepth();
  // Close the sheets above the entry we came back to, top first. One that cannot close now (a
  // save under way) keeps its entry, so the next back press asks it again.
  for (let i = openSheets.length - 1; i >= 0; i--) {
    const sheet = openSheets[i]!;
    if (sheet.depth === null || sheet.depth <= depth) continue;
    if (!sheet.handler.current()) {
      window.history.pushState({ ...window.history.state, sunSheet: sheet.depth }, '');
      break;
    }
  }
}

/** Registers an open sheet. `onBack` returns true when the sheet took the back press. */
export function useSheetBack(onBack: BackHandler) {
  const handler = useRef(onBack);
  handler.current = onBack;
  useEffect(() => {
    const sheet: OpenSheet = { handler, depth: null };
    openSheets.push(sheet);
    if (usesWebHistory()) {
      if (!listening) {
        window.addEventListener('popstate', onPopState);
        listening = true;
      }
      sheet.depth = entryDepth() + 1;
      window.history.pushState({ ...window.history.state, sunSheet: sheet.depth }, '');
    }
    return () => {
      openSheets.splice(openSheets.indexOf(sheet), 1);
      // Closed by its own buttons while its entry is still the current one: drop the entry.
      if (sheet.depth !== null && entryDepth() === sheet.depth) {
        ownPops++;
        window.history.back();
      }
    };
  }, []);
}

/**
 * For a page change back while sheets are open: how many sheet entries sit above the page, so the
 * router steps over them too. The sheets then leave history alone when they close.
 */
export function takeSheetEntries(): number {
  if (!usesWebHistory()) return 0;
  for (const sheet of openSheets) sheet.depth = null;
  return entryDepth();
}

/** Offers the back press to the top sheet. False means the app goes back a page, as always. */
export function handleBack(): boolean {
  return openSheets[openSheets.length - 1]?.handler.current() ?? false;
}

export function installBackHandler() {
  window.sunHandleBack = handleBack;
}
