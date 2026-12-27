import { useLayoutEffect, type RefObject } from 'react';

export type CellLimits = { min: number; max: number };

/**
 * The phone squares take whatever height the screen leaves, small enough for a six-week month on a
 * short phone and tall enough to fill a tablet.
 */
export const CAL_CELL_LIMITS: CellLimits = { min: 24, max: 160 };
/** The computer squares carry the institution name in each half, so they need more height. */
export const CAL_DESKTOP_CELL_LIMITS: CellLimits = { min: 56, max: 170 };
/** Usual size, for when the screen cannot be measured. */
export const CAL_CELL_DEFAULT_PX = 80;
/** Space kept between the last week and the floating bottom bar. */
export const CAL_NAV_CLEARANCE_PX = 8;
/** A pinned top taller than this share of the screen would leave no room for the month. */
const PINNED_TOP_MAX_SHARE = 0.6;

export type FitInput = {
  /** Height of the visible screen. */
  viewportHeight: number;
  /** Where the grid starts, measured from the top of the page (not the scrolled view). */
  gridTop: number;
  /** Space taken under the grid (legend, filters, floating bar, safe area, clearance). */
  bottomReserve: number;
  weeks: number;
  rowGap: number;
  paddingTop: number;
  limits?: CellLimits;
};

/**
 * Height of each day square so the whole month fits between where the grid starts and the bottom
 * bar, without scrolling. On screens too short even for the smallest squares, the page scrolls.
 */
export function fitCalendarCellHeight(input: FitInput): number {
  const { viewportHeight, gridTop, bottomReserve, weeks, rowGap, paddingTop } = input;
  const { min, max } = input.limits ?? CAL_CELL_LIMITS;
  if (weeks <= 0 || !Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return CAL_CELL_DEFAULT_PX;
  }
  const rowsArea =
    viewportHeight - bottomReserve - gridTop - paddingTop - rowGap * Math.max(0, weeks - 1);
  const height = Math.floor(rowsArea / weeks);
  return Math.min(max, Math.max(min, height));
}

function px(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** What sits under the month and must stay in view with it: legend and filters. */
function belowGridReserve(grid: HTMLElement, layout: Element | null): number {
  const below = layout?.querySelector<HTMLElement>('[data-cal-below]');
  if (!below) return 0;
  const height = below.getBoundingClientRect().bottom - grid.getBoundingClientRect().bottom;
  return Math.max(0, height);
}

/** Bottom padding of the page around the calendar; going past it would make the page scroll. */
function pagePaddingBottom(grid: HTMLElement): number {
  let total = 0;
  for (let el = grid.parentElement; el; el = el.parentElement) {
    total += px(getComputedStyle(el).paddingBottom);
    if (el.classList.contains('sol-main')) break;
  }
  return total;
}

/** Space the floating bottom bar takes from the bottom of the screen; little when it is not floating. */
function bottomReserveFor(viewportHeight: number): number {
  const nav = document.querySelector<HTMLElement>('.sol-bottom-nav');
  if (!nav || getComputedStyle(nav).position !== 'fixed') return 16;
  const navTop = nav.getBoundingClientRect().top;
  if (!(navTop > 0 && navTop < viewportHeight)) return 16;
  return viewportHeight - navTop + CAL_NAV_CLEARANCE_PX;
}

/**
 * Sizes the day squares (through the `--cal-cell-h` variable on the grid's wrapper) so the whole
 * month, its legend and the filters are visible on any screen height, without scrolling.
 */
export function useFitCalendarRows(
  gridRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  rebindKey: string,
  limits: CellLimits = CAL_CELL_LIMITS,
): void {
  const { min, max } = limits;
  useLayoutEffect(() => {
    const grid = gridRef.current;
    const wrap = grid?.parentElement;
    if (!grid || !wrap) return;
    if (!enabled) {
      wrap.style.removeProperty('--cal-cell-h');
      return;
    }

    const layout = grid.closest<HTMLElement>('[data-cal-layout]');
    const body = grid.closest<HTMLElement>('.sol-cal-body');
    const title = layout?.querySelector<HTMLElement>('[data-cal-top] .sol-cal-title-row');
    let frame = 0;
    let last = '';
    const measure = () => {
      frame = 0;
      // The visible height: on phones the browser bar and the keyboard shrink it below innerHeight.
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      // Match the narrow grid container query even when CSS zoom reduces the usable width.
      const rootFontSize = px(getComputedStyle(document.documentElement).fontSize);
      const compact = Boolean(
        title && body && body.clientWidth > 0 && body.clientWidth <= 14 * rootFontSize,
      );
      layout?.toggleAttribute('data-cal-compact', compact);
      const styles = getComputedStyle(grid);
      const height = fitCalendarCellHeight({
        viewportHeight,
        gridTop: grid.getBoundingClientRect().top + window.scrollY,
        bottomReserve:
          Math.max(bottomReserveFor(viewportHeight), pagePaddingBottom(grid)) +
          belowGridReserve(grid, layout),
        weeks: grid.querySelectorAll('[role="row"]').length,
        rowGap: px(styles.rowGap),
        paddingTop: px(styles.paddingTop),
        limits: { min, max },
      });
      const next = `${height}px`;
      if (next !== last) {
        last = next;
        wrap.style.setProperty('--cal-cell-h', next);
      }
      const top = layout?.querySelector<HTMLElement>('[data-cal-top]');
      // Compare the rendered height with the viewport so an enlarged top can scroll away.
      const pinned =
        (top?.getBoundingClientRect().height ?? 0) <= viewportHeight * PINNED_TOP_MAX_SHARE;
      layout?.toggleAttribute('data-cal-unpinned', !pinned);
      // Keyboard focus on a day scrolls it clear of the pinned top.
      const stickyTop = compact ? title : pinned ? top : null;
      wrap.style.setProperty('--cal-top-h', `${stickyTop?.offsetHeight ?? 0}px`);
      if (compact) layout?.style.setProperty('--cal-top-h', `${title?.offsetHeight ?? 0}px`);
      else layout?.style.removeProperty('--cal-top-h');
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    // Content above the grid (summary, next-guardia card, fonts loading) moves its top.
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule());
    if (observer && layout) observer.observe(layout);
    if (observer && title) observer.observe(title);
    if (observer && body) observer.observe(body);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      observer?.disconnect();
      layout?.removeAttribute('data-cal-compact');
      layout?.style.removeProperty('--cal-top-h');
    };
  }, [gridRef, enabled, rebindKey, min, max]);
}
