/** The 24-hour dial of the welcome screen: 0 h at the top, clockwise, 15 degrees per hour. */

/** Hours of the shift drawn on the dial. */
export const DIAL_SHIFT_HOURS = 12;
export const DAY_START = 7;
export const NIGHT_START = 19;

export function hourToAngle(hour: number): number {
  return hour * 15;
}

/** Whole hour (0 to 23) under an angle, whatever number of turns it carries. */
export function angleToHour(angle: number): number {
  return ((Math.round(angle / 15) % 24) + 24) % 24;
}

/** Angle of a point seen from the centre of the dial: 0 at the top, clockwise, 0 to 360. */
export function pointAngle(dx: number, dy: number): number {
  return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
}

/** The turn from one angle to another by the short way, -180 to 180. */
export function shortTurn(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/**
 * How much of the shift is by day: 1 for 7 to 19, 0 for 19 to 7. The change happens between two
 * whole hours, so the sky never rests on a grey where the text would be hard to read.
 */
export function daylight(angle: number): number {
  const away = Math.abs(shortTurn(hourToAngle(DAY_START), angle));
  return Math.min(1, Math.max(0, (88 - away) / 10));
}

export function twoDigitHour(hour: number): string {
  return `${String(((hour % 24) + 24) % 24).padStart(2, '0')}:00`;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

const DIAL_MIN = 132;
const DIAL_MAX = 330;
/** Under this many px the small sun of the other pages says nothing: it leaves its place. */
const SMALL_MIN = 48;

/**
 * Size of the sun, in px, for the height the first page leaves it, and how much it shrinks on
 * the second and third pages, down to nothing where only their texts fit.
 */
export function fitDial({
  width,
  firstPage,
  otherPages,
}: {
  width: number;
  firstPage: number;
  otherPages: number;
}): { dial: number; small: number } {
  const dial = Math.floor(Math.max(DIAL_MIN, Math.min(DIAL_MAX, width * 0.76, firstPage)));
  return { dial, small: otherPages < SMALL_MIN ? 0 : Math.min(0.62, otherPages / dial) };
}
