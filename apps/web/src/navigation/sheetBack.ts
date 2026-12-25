import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';

declare global {
  interface Window {
    /** Called by MainActivity.java when the Android back button is pressed. */
    sunHandleBack?: () => boolean;
  }
}

/**
 * What a sheet did with a back press: true, it is closing; 'stay', it took the press but stays
 * open (a save is running); false, it does not close, so the press is the page's.
 */
export type SheetBackResult = boolean | 'stay';
type BackHandler = () => SheetBackResult;
type OpenSheet = {
  handler: { current: BackHandler };
  /** False for a sheet that never closes: it leaves the back press to the page. */
  active: { current: boolean };
  /** The page is changing under it, so it no longer holds the back press. */
  left: boolean;
};

/**
 * Open sheets, the top one last. In the Android app the back button asks `handleBack` first, so
 * sheets add no history entry there. On the web the browser's back button (and Android's, in
 * Chrome) goes through history: while a sheet that can close is open, one extra entry for the same
 * page (the guard) sits on top, and going back from it closes the top sheet and stays on the page,
 * like in the app (Questão, 24/12: with "Exportar planilla" open, back left Ajustes).
 *
 * The guard is removed by our own step back only once no sheet needs it, a moment after the last
 * one closes, so a sheet that closes as another opens (or React mounting twice) keeps one guard.
 * Pops that only add or remove the guard never reach the router.
 */
const openSheets: OpenSheet[] = [];
/** The id written in our guard entry while it is the current entry; 0 when it is not. */
let guardId = 0;
let lastGuardId = 0;
/** Work waiting for our own step back to land; null when none is on its way. */
let ownPop: Array<() => void> | null = null;
let removalTimer: ReturnType<typeof setTimeout> | null = null;
let listening = false;
const seenPops = new WeakSet<Event>();
const routerSkips = new WeakSet<Event>();

const usesWebHistory = () =>
  typeof window !== 'undefined' &&
  typeof window.history?.pushState === 'function' &&
  !Capacitor.isNativePlatform();

const stateGuard = (): unknown =>
  (window.history.state as { sunSheetGuard?: unknown } | null)?.sunSheetGuard;
const guardOnTop = () => guardId !== 0 && stateGuard() === guardId;
const holding = () => openSheets.filter((sheet) => sheet.active.current && !sheet.left);

function pushGuard() {
  const page = { ...(window.history.state as Record<string, unknown> | null) };
  delete page.sunSheetGuard;
  guardId = ++lastGuardId;
  window.history.pushState({ ...page, sunSheetGuard: guardId }, '');
}

function ensureGuard() {
  if (!usesWebHistory() || ownPop || holding().length === 0 || guardOnTop()) return;
  pushGuard();
}

/** Steps back over our guard; `after` runs once that step has landed. */
function stepBackOverGuard(after?: () => void) {
  if (ownPop) {
    if (after) ownPop.push(after);
    return;
  }
  ownPop = after ? [after] : [];
  guardId = 0;
  window.history.back();
}

function scheduleRemoval() {
  if (removalTimer) return;
  removalTimer = setTimeout(() => {
    removalTimer = null;
    if (holding().length === 0 && guardOnTop()) stepBackOverGuard();
  }, 0);
}

function onPopState(event: Event) {
  if (seenPops.has(event)) return;
  seenPops.add(event);
  if (ownPop) {
    // Our own step back over the guard.
    const after = ownPop;
    ownPop = null;
    routerSkips.add(event);
    for (const run of after) run();
    ensureGuard();
    return;
  }
  const landed = stateGuard();
  if (typeof landed === 'number') {
    // Onto an old guard entry. With sheets open it is theirs again; otherwise it is not a page:
    // the router shows the page it copies, and we step back off it.
    if (holding().length > 0) {
      routerSkips.add(event);
      guardId = landed;
    } else {
      guardId = landed;
      stepBackOverGuard();
    }
    return;
  }
  if (guardId === 0) return; // An ordinary page change.
  guardId = 0;
  const sheets = holding();
  const top = sheets[sheets.length - 1];
  if (!top) return;
  routerSkips.add(event);
  const result = top.handler.current();
  if (result === false) {
    // It does not close after all: the press is the page's, as in the app.
    window.history.back();
    return;
  }
  if (result === 'stay' || sheets.length > 1) pushGuard();
}

/**
 * For the router, on popstate: true when the step only added or removed a sheet's guard entry, so
 * the page has not changed. Safe to call before or after this module's own listener.
 */
export function sheetStepOnly(event: Event): boolean {
  if (usesWebHistory()) onPopState(event);
  return routerSkips.has(event);
}

/**
 * For the router, before it changes page while sheets may be open: steps back over the guard
 * first, so the new page does not sit on top of it, then runs `historyStep` (push, replace or go).
 */
export function changePageAfterSheets(historyStep: () => void) {
  if (!usesWebHistory() || (!guardOnTop() && !ownPop)) {
    historyStep();
    return;
  }
  for (const sheet of openSheets) sheet.left = true;
  if (removalTimer) {
    clearTimeout(removalTimer);
    removalTimer = null;
  }
  stepBackOverGuard(historyStep);
}

/**
 * Registers an open sheet. `onBack` says what the sheet did with a back press. `active` is false
 * for a sheet that cannot close: it adds no history entry and leaves the press to the page.
 */
export function useSheetBack(onBack: BackHandler, active = true) {
  const handler = useRef(onBack);
  handler.current = onBack;
  const isActive = useRef(active);
  isActive.current = active;
  useEffect(() => {
    const sheet: OpenSheet = { handler, active: isActive, left: false };
    openSheets.push(sheet);
    if (usesWebHistory()) {
      if (!listening) {
        window.addEventListener('popstate', onPopState, true);
        listening = true;
      }
      ensureGuard();
    }
    return () => {
      openSheets.splice(openSheets.indexOf(sheet), 1);
      if (usesWebHistory()) scheduleRemoval();
    };
  }, []);
  useEffect(() => {
    if (!usesWebHistory()) return;
    if (active) ensureGuard();
    else scheduleRemoval();
  }, [active]);
}

/** Offers the back press to the top sheet. False means the app goes back a page, as always. */
export function handleBack(): boolean {
  return (openSheets[openSheets.length - 1]?.handler.current() ?? false) !== false;
}

export function installBackHandler() {
  window.sunHandleBack = handleBack;
}
