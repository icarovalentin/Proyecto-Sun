// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';
import { useMonthSwipe, WHEEL_MONTH_COOLDOWN_MS } from '../src/calendar/useMonthSwipe';

// Desktop web: Icaro asked for the month to change again with the arrow buttons, a mouse drag
// or a trackpad swipe over the calendar, and for the side cards to stay in view while only the
// calendar scrolls.

const styles = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');
const dbs: SunDatabase[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

function SwipeHarness(props: { onChange: (d: -1 | 1) => void; onDay: () => void }) {
  const swipe = useMonthSwipe(props.onChange);
  return (
    <div data-testid="grid" {...swipe}>
      <button type="button" onClick={props.onDay}>
        día
      </button>
    </div>
  );
}

describe('month swipe with a mouse and a trackpad', () => {
  it('changes month on a horizontal mouse drag and swallows the click that ends it', () => {
    const onChange = vi.fn();
    const onDay = vi.fn();
    render(<SwipeHarness onChange={onChange} onDay={onDay} />);
    const day = screen.getByRole('button', { name: 'día' });

    fireEvent.pointerDown(day, { pointerType: 'mouse', button: 0, clientX: 300, clientY: 100 });
    fireEvent.pointerUp(day, { pointerType: 'mouse', button: 0, clientX: 150, clientY: 110 });
    fireEvent.click(day);
    expect(onChange).toHaveBeenCalledWith(1);
    expect(onDay).not.toHaveBeenCalled();

    fireEvent.pointerDown(day, { pointerType: 'mouse', button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerUp(day, { pointerType: 'mouse', button: 0, clientX: 260, clientY: 100 });
    expect(onChange).toHaveBeenLastCalledWith(-1);

    // A plain click (no drag) still opens the day.
    fireEvent.pointerDown(day, { pointerType: 'mouse', button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerUp(day, { pointerType: 'mouse', button: 0, clientX: 103, clientY: 101 });
    fireEvent.click(day);
    expect(onDay).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('changes month once per horizontal trackpad swipe and ignores vertical scrolling', () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const onChange = vi.fn();
    render(<SwipeHarness onChange={onChange} onDay={() => {}} />);
    const grid = screen.getByTestId('grid');

    fireEvent.wheel(grid, { deltaX: 5, deltaY: 120 });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.wheel(grid, { deltaX: 50, deltaY: 0 });
    now += 16;
    fireEvent.wheel(grid, { deltaX: 50, deltaY: 0 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(1);

    // Momentum from the same swipe does not skip a second month.
    for (let i = 0; i < 10; i++) {
      now += 16;
      fireEvent.wheel(grid, { deltaX: 60, deltaY: 0 });
    }
    expect(onChange).toHaveBeenCalledTimes(1);

    now += WHEEL_MONTH_COOLDOWN_MS + 500;
    fireEvent.wheel(grid, { deltaX: -100, deltaY: 0 });
    expect(onChange).toHaveBeenLastCalledWith(-1);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe('desktop Calendario', () => {
  async function renderDesktop() {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('960px'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    const db = new SunDatabase(`desktop-month-nav-${crypto.randomUUID()}`);
    dbs.push(db);
    const store = new SunStore({
      db,
      nativeBridge: null,
      nowDate: () => new Date('2026-12-03T12:00:00Z'),
    });
    await store.refresh();
    const view = render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={() => {}} />
      </SunProvider>,
    );
    await act(async () => {});
    return view;
  }

  it('moves between months with the arrow buttons and comes back with Hoy', async () => {
    const view = await renderDesktop();
    const title = () => view.container.querySelector('h1')!.textContent ?? '';
    expect(title()).toMatch(/Diciembre/);

    fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(title()).toMatch(/Enero/);
    expect(title()).toMatch(/2027/);

    fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
    expect(title()).toMatch(/Noviembre/);

    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(title()).toMatch(/Diciembre/);
  });

  it('keeps the side cards in view while the calendar scrolls', async () => {
    const view = await renderDesktop();
    expect(view.container.querySelector('.sol-cal-desktop-rail')).not.toBeNull();
    expect(styles).toMatch(/\.sol-cal-desktop-rail\s*\{[^}]*position:\s*sticky;/);
    expect(styles).toMatch(/\.sol-cal-desktop-rail\s*\{[^}]*align-self:\s*flex-start;/);
  });
});
