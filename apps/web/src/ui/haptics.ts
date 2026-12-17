/** Short vibrations for touch gestures, in milliseconds. */
export const HAPTIC = {
  /** The hold completed and the guardia is now under the finger. */
  pickUp: 15,
  /** The finger let go over another day. */
  drop: 10,
} as const;

/**
 * Vibrates the phone briefly when the browser or the Android app allows it.
 * Desktop browsers, iPhones and blocked vibration simply do nothing.
 */
export function vibrate(ms: number): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(ms);
  } catch {
    // Some browsers throw when vibration is not allowed; the gesture works without it.
  }
}
