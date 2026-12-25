import { useLayoutEffect, type RefObject } from 'react';

/** Day squares never grow past their usual mobile size, nor shrink below a comfortable tap target. */
export const CAL_CELL_MAX_PX = 80;
export const CAL_CELL_MIN_PX = 44;
/** Space kept between the last week and the floating bottom bar. */
export const CAL_NAV_CLEARANCE_PX = 8;

export type FitInput = {
  /** Height of the visible screen. */
  viewportHeight: number;
  /** Where the grid starts, measured from the top of the page (not the scrolled view). */
  gridTop: number;
  /** Space taken at the bottom of the screen (floating bar, safe area, clearance). */
  bottomReserve: number;
  weeks: number;
  rowGap: number;
  paddingTop: number;
};

/**
 * Height of each day square so the whole month fits between where the grid starts and the bottom
 * bar, without scrolling. Clamped to the design size on tall screens and to a minimum tap target on
 * very short ones (there the page still scrolls, as before).
 */
export function fitCalendarCellHeight(input: FitInput): number {
  const { viewportHeight, gridTop, bottomReserve, weeks, rowGap, paddingTop } = input;
  if (weeks <= 0 || !Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return CAL_CELL_MAX_PX;
  }
  const rowsArea =
    viewportHeight - bottomReserve - gridTop - paddingTop - rowGap * Math.max(0, weeks - 1);
  const height = Math.floor(rowsArea / weeks);
  return Math.min(CAL_CELL_MAX_PX, Math.max(CAL_CELL_MIN_PX, height));
}

function px(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** The row of institution chips under the month, so it is not left behind the bar; one line of it. */
function filtersReserve(grid: HTMLElement): number {
  const filters = grid.closest('.sol-cal-layout')?.querySelector<HTMLElement>('.sol-cal-filters');
  // The round Calendario button stands a little above the bar.
  return filters ? Math.min(filters.offsetHeight, 40) + 14 : 0;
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
 * Mobile calendar: sizes the day squares (through the `--cal-cell-h` variable on the grid's wrapper)
 * so the whole month is visible above the bottom bar on any screen height.
 */
export function useFitCalendarRows(
  gridRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  rebindKey: string,
): void {
  useLayoutEffect(() => {
    const grid = gridRef.current;
    const wrap = grid?.parentElement;
    if (!grid || !wrap) return;
    if (!enabled) {
      wrap.style.removeProperty('--cal-cell-h');
      return;
    }

    let frame = 0;
    let last = '';
    const measure = () => {
      frame = 0;
      // The visible height: on phones the browser bar and the keyboard shrink it below innerHeight.
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const styles = getComputedStyle(grid);
      const height = fitCalendarCellHeight({
        viewportHeight,
        gridTop: grid.getBoundingClientRect().top + window.scrollY,
        bottomReserve: bottomReserveFor(viewportHeight) + filtersReserve(grid),
        weeks: grid.querySelectorAll('[role="row"]').length,
        rowGap: px(styles.rowGap),
        paddingTop: px(styles.paddingTop),
      });
      const next = `${height}px`;
      if (next !== last) {
        last = next;
        wrap.style.setProperty('--cal-cell-h', next);
      }
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    // Content above the grid (summary, next-guardia card, a warning, fonts loading) moves its top.
    const layout = grid.closest('.sol-cal-layout');
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule());
    if (observer && layout) observer.observe(layout);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      observer?.disconnect();
    };
  }, [gridRef, enabled, rebindKey]);
}
