// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useRef } from 'react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAL_CELL_DEFAULT_PX,
  CAL_CELL_LIMITS,
  CAL_NOTICE_PEEK_PX,
  fitCalendarCellHeight,
  useFitCalendarRows,
} from '../src/calendar/useFitCalendarRows';

const base = { bottomReserve: 110, rowGap: 3, paddingTop: 6 };

describe('fitCalendarCellHeight', () => {
  it('grows the squares to fill a tall screen, up to the limit', () => {
    // 1000 - 110 - 300 - 6 - 3*4 = 572 for five weeks.
    expect(fitCalendarCellHeight({ ...base, viewportHeight: 1000, gridTop: 300, weeks: 5 })).toBe(
      114,
    );
    expect(fitCalendarCellHeight({ ...base, viewportHeight: 3000, gridTop: 300, weeks: 5 })).toBe(
      CAL_CELL_LIMITS.max,
    );
  });

  it('shrinks the squares so all weeks end above the bottom bar', () => {
    // 760 - 110 - 300 - 6 - 3*5 = 329 for six weeks.
    const height = fitCalendarCellHeight({ ...base, viewportHeight: 760, gridTop: 300, weeks: 6 });
    expect(height).toBe(54);
    expect(300 + 6 + height * 6 + 3 * 5).toBeLessThanOrEqual(760 - 110);
  });

  it('never goes below the smallest tap target on very short screens', () => {
    expect(fitCalendarCellHeight({ ...base, viewportHeight: 500, gridTop: 300, weeks: 6 })).toBe(
      CAL_CELL_LIMITS.min,
    );
  });

  it('falls back to the usual size without a measurable screen', () => {
    expect(fitCalendarCellHeight({ ...base, viewportHeight: 0, gridTop: 0, weeks: 6 })).toBe(
      CAL_CELL_DEFAULT_PX,
    );
  });
});

function Grid({ enabled, weeks, notice }: { enabled: boolean; weeks: number; notice?: boolean }) {
  const gridRef = useRef<HTMLDivElement>(null);
  useFitCalendarRows(gridRef, enabled, `${weeks}`);
  return (
    <div className="sol-cal-layout" data-cal-layout="">
      <div className="sol-cal-grid-wrap" data-testid="wrap">
        <div ref={gridRef} className="sol-cal-grid" data-testid="grid">
          {Array.from({ length: weeks }, (_, i) => (
            <div key={i} role="row" />
          ))}
        </div>
      </div>
      <div data-cal-below="" />
      {notice && <div data-cal-notices="" />}
    </div>
  );
}

describe('useFitCalendarRows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.querySelector('.sol-bottom-nav')?.remove();
  });

  it('sets the square height from the space between the grid and the floating bar', () => {
    const innerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 760 });
    const nav = document.createElement('nav');
    nav.className = 'sol-bottom-nav';
    nav.style.position = 'fixed';
    document.body.appendChild(nav);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return { top: this === nav ? 658 : 300, bottom: 400 } as DOMRect;
    });

    const { getByTestId } = render(<Grid enabled weeks={6} />);
    // Reserve = 760 - 658 + 8 = 110; rows area = 760 - 110 - 300 - 0 (no gap/padding in jsdom).
    expect(getByTestId('wrap').style.getPropertyValue('--cal-cell-h')).toBe(
      `${Math.floor((760 - 110 - 300) / 6)}px`,
    );
    if (innerHeight) Object.defineProperty(window, 'innerHeight', innerHeight);
    else delete (window as { innerHeight?: number }).innerHeight;
  });

  it('uses the visible height when the browser reports one (visualViewport)', () => {
    const innerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 760 });
    vi.stubGlobal('visualViewport', {
      height: 700,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 300,
      bottom: 400,
    } as DOMRect);

    const { getByTestId } = render(<Grid enabled weeks={6} />);
    // No floating bar: reserve is 16; rows area = 700 - 16 - 300.
    expect(getByTestId('wrap').style.getPropertyValue('--cal-cell-h')).toBe(
      `${Math.floor((700 - 16 - 300) / 6)}px`,
    );
    vi.unstubAllGlobals();
    if (innerHeight) Object.defineProperty(window, 'innerHeight', innerHeight);
    else delete (window as { innerHeight?: number }).innerHeight;
  });

  it('leaves room for the legend, and for the start of a warning when there is one', () => {
    vi.stubGlobal('visualViewport', {
      height: 700,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return { top: 300, bottom: this.hasAttribute('data-cal-below') ? 460 : 400 } as DOMRect;
    });
    const height = (notice: boolean) => {
      const view = render(<Grid enabled weeks={6} notice={notice} />);
      const value = view.getByTestId('wrap').style.getPropertyValue('--cal-cell-h');
      view.unmount();
      return value;
    };
    // No floating bar: 16. The legend and filters take 60 under the grid.
    expect(height(false)).toBe(`${Math.floor((700 - 16 - 60 - 300) / 6)}px`);
    expect(height(true)).toBe(`${Math.floor((700 - 16 - 60 - CAL_NOTICE_PEEK_PX - 300) / 6)}px`);
    vi.unstubAllGlobals();
  });

  it('leaves the squares alone when it is off', () => {
    const { getByTestId } = render(<Grid enabled={false} weeks={6} />);
    expect(getByTestId('wrap').style.getPropertyValue('--cal-cell-h')).toBe('');
  });
});

describe('calendar styles', () => {
  const styles = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');

  it('reads the fitted height on mobile only', () => {
    expect(styles).toMatch(
      /@media \(max-width: 959px\) \{[^@]*\.sol-split--calendar \{\s*height: var\(--cal-cell-h, 80px\);/,
    );
  });
});
