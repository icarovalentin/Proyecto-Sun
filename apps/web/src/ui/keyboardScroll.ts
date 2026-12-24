/**
 * Phone keyboard over a form: what to scroll so the field being typed in shows, with the main
 * button under it only when both fit. Shared by the sheets; the sign-in screen follows the same
 * rules (PR #250).
 */

/** Gap kept between what must show and the edges of the visible area. */
export const VISIBLE_MARGIN = 8;
/** A change of the visible height this big is the keyboard; smaller ones are Chrome's address bar. */
export const KEYBOARD_STEP = 100;

export interface KeyboardScrollInput {
  fieldTop: number;
  fieldBottom: number;
  /** Bottom of the main button, when it should come along with the field. */
  buttonBottom: number | null;
  visibleTop: number;
  visibleBottom: number;
}

/**
 * How far to scroll (positive: the content moves up). Moves as little as it can, and not at all
 * when what matters already shows, so the content never jumps away from where the person left it.
 */
export function keyboardScrollDelta({
  fieldTop,
  fieldBottom,
  buttonBottom,
  visibleTop,
  visibleBottom,
}: KeyboardScrollInput): number {
  const room = visibleBottom - visibleTop - 2 * VISIBLE_MARGIN;
  const bothFit = buttonBottom !== null && buttonBottom - fieldTop <= room;
  const lowest = bothFit ? buttonBottom : fieldBottom;
  // Scrolling less than `least` leaves the bottom covered; more than `most` hides the field's top.
  const least = lowest - (visibleBottom - VISIBLE_MARGIN);
  const most = fieldTop - (visibleTop + VISIBLE_MARGIN);
  if (least > most) return most;
  if (least > 0) return least;
  if (most < 0) return most;
  return 0;
}
