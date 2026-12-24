import { useEffect, useRef } from 'react';

declare global {
  interface Window {
    /** Called by MainActivity.java when the Android back button is pressed. */
    sunHandleBack?: () => boolean;
  }
}

type BackHandler = () => boolean;

/** Open sheets, the top one last. Sheets add no history entry, so page navigation is unchanged. */
const openSheets: { current: BackHandler }[] = [];

/** Registers an open sheet. `onBack` returns true when the sheet took the back press. */
export function useSheetBack(onBack: BackHandler) {
  const handler = useRef(onBack);
  handler.current = onBack;
  useEffect(() => {
    openSheets.push(handler);
    return () => {
      openSheets.splice(openSheets.indexOf(handler), 1);
    };
  }, []);
}

/** Offers the back press to the top sheet. False means the app goes back a page, as always. */
export function handleBack(): boolean {
  return openSheets[openSheets.length - 1]?.current() ?? false;
}

export function installBackHandler() {
  window.sunHandleBack = handleBack;
}
