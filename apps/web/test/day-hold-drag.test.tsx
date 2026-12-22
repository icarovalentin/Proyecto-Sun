// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';

let seq = 0;
const dbs: SunDatabase[] = [];

function makeStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-day-hold-${++seq}`);
  dbs.push(db);
  const clock: Clock = { now: () => nowIso };
  return new SunStore({ db, clock, nativeBridge: null, nowDate: () => new Date(nowIso) });
}

/** Where each day sits on the fake screen: elementFromPoint answers with that day. */
let pointTarget: Element | null = null;
let vibrate: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Element.prototype.setPointerCapture = function () {};
  Element.prototype.releasePointerCapture = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  pointTarget = null;
  vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => pointTarget,
  });
});

afterEach(async () => {
  cleanup();
  document.body.style.overflow = '';
  vi.restoreAllMocks();
  for (const db of dbs.splice(0)) await db.delete();
});

type FakeTouch = { identifier: number; clientX: number; clientY: number; target: EventTarget };

function touch(target: Element, x: number, y = 200): FakeTouch {
  return { identifier: 1, clientX: x, clientY: y, target };
}

function fire(target: Element, type: string, touches: FakeTouch[], changed: FakeTouch[]) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    touches: { value: touches },
    targetTouches: { value: touches },
    changedTouches: { value: changed },
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function renderCalendar(extra?: (store: SunStore) => Promise<void>) {
  const store = makeStore();
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'IPS Ingavi',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
      nocturna: { semana: 60_000, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.saveGuardia(inst.id, { date: '2026-12-03', start: '07:00', end: '19:00' });
  await extra?.(store);
  const view = render(
    <SunProvider store={store} remote={null}>
      <CalendarioScreen
        initialPeriod="2026-12"
        onNavigate={() => {}}
        gestureThresholds={{ longPressMs: 250 }}
      />
    </SunProvider>,
  );
  const day = (date: string) =>
    view.container.querySelector<HTMLButtonElement>(`button[data-date="${date}"]`)!;
  await waitFor(() => expect(day('2026-12-03')).toBeInTheDocument());
  return { store, view, day };
}

describe('hold a day and drag its guardia to another day (touch)', () => {
  it('carries the guardia to the day where the finger lets go, asking first', async () => {
    const { store, day } = await renderCalendar();
    const source = day('2026-12-03');
    const target = day('2026-12-05');

    fire(source, 'touchstart', [touch(source, 100)], [touch(source, 100)]);
    await wait(320);
    // Holding fades the source without marking it as a drop target.
    expect(source).toHaveClass('is-drag-source');
    expect(source).not.toHaveClass('is-drop-target');
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenLastCalledWith(15);

    pointTarget = target;
    const move = fire(source, 'touchmove', [touch(source, 300)], [touch(source, 300)]);
    expect(move.defaultPrevented).toBe(true);
    expect(target).toHaveClass('is-drop-target');
    const lift = fire(source, 'touchend', [], [touch(source, 300)]);
    expect(lift.defaultPrevented).toBe(true);
    // Letting go on another day buzzes again, shorter.
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(vibrate).toHaveBeenLastCalledWith(10);

    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('¿Mover esta guardia?');
    // The finger travelled 200px sideways, but the month stays on December.
    expect(day('2026-12-05')).toBeInTheDocument();
    expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');
    expect(target).not.toHaveClass('is-drop-target');
  });

  it('cancels when the finger lifts outside the grid after hovering over another day', async () => {
    const { store, day } = await renderCalendar();
    const source = day('2026-12-03');
    const target = day('2026-12-05');

    fire(source, 'touchstart', [touch(source, 100)], [touch(source, 100)]);
    await wait(320);
    pointTarget = target;
    fire(source, 'touchmove', [touch(source, 300)], [touch(source, 300)]);
    expect(target).toHaveClass('is-drop-target');

    pointTarget = null;
    const lift = fire(source, 'touchend', [], [touch(source, 400)]);
    expect(lift.defaultPrevented).toBe(true);
    expect(target).not.toHaveClass('is-drop-target');
    expect(document.querySelector('.sol-cal-drag-ghost')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');
  });

  it('cancels a touch drag on pointer cancellation and removes the ghost', async () => {
    const { store, day } = await renderCalendar();
    const source = day('2026-12-03');
    const target = day('2026-12-05');
    const ghost = () => document.querySelector('.sol-cal-drag-ghost');

    fire(source, 'touchstart', [touch(source, 100)], [touch(source, 100)]);
    await wait(320);
    pointTarget = target;
    fire(source, 'touchmove', [touch(source, 300)], [touch(source, 300)]);
    expect(ghost()).toBeInTheDocument();
    expect(target).toHaveClass('is-drop-target');

    fire(source, 'touchcancel', [], [touch(source, 300)]);
    expect(ghost()).not.toBeInTheDocument();
    expect(source).not.toHaveClass('is-drag-source');
    expect(target).not.toHaveClass('is-drop-target');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');
  });

  it('a quick sideways swipe without holding still changes month', async () => {
    const { day, view } = await renderCalendar();
    const source = day('2026-12-03');

    fire(source, 'touchstart', [touch(source, 300)], [touch(source, 300)]);
    fire(source, 'touchmove', [touch(source, 120)], [touch(source, 120)]);
    fire(source, 'touchend', [], [touch(source, 120)]);
    await wait(320);

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(vibrate).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(view.container.querySelector('button[data-date="2027-01-15"]')).toBeInTheDocument(),
    );
  });

  it('letting go on the same day moves nothing and does not open it', async () => {
    const { day } = await renderCalendar();
    const source = day('2026-12-03');

    fire(source, 'touchstart', [touch(source, 100)], [touch(source, 100)]);
    await wait(320);
    pointTarget = source;
    const lift = fire(source, 'touchend', [], [touch(source, 100)]);

    expect(lift.defaultPrevented).toBe(true);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(source).not.toHaveClass('is-drop-target');
    // Only the pick-up buzzed; nothing was dropped.
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('holding an empty day carries nothing', async () => {
    const { day } = await renderCalendar();
    const empty = day('2026-12-09');

    fire(empty, 'touchstart', [touch(empty, 100)], [touch(empty, 100)]);
    await wait(320);
    const move = fire(empty, 'touchmove', [touch(empty, 140)], [touch(empty, 140)]);

    expect(move.defaultPrevented).toBe(false);
    expect(empty).not.toHaveClass('is-drop-target');
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('still carries the guardia where the phone cannot vibrate', async () => {
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined });
    const { day } = await renderCalendar();
    const source = day('2026-12-03');
    const target = day('2026-12-05');

    fire(source, 'touchstart', [touch(source, 100)], [touch(source, 100)]);
    await wait(320);
    pointTarget = target;
    fire(source, 'touchmove', [touch(source, 300)], [touch(source, 300)]);
    fire(source, 'touchend', [], [touch(source, 300)]);

    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });

  it('carries the jornada under the finger, even when it is locked', async () => {
    const { store, day } = await renderCalendar(async (s) => {
      const paid = await s.saveInstitution({
        name: 'Sanatorio Paid',
        color: '#C2410C',
        rates: {
          diurna: { semana: 50_000, finde: null, feriado: null },
          nocturna: { semana: 60_000, finde: null, feriado: null },
        },
        times: DEFAULT_TIMES,
        diaPago: 5,
      });
      await s.saveGuardia(paid.id, { date: '2026-12-03', start: '19:00', end: '07:00' });
      await s.markBatchPaid(paid.id, '2026-12', { paidOn: '2026-12-02' });
    });
    const source = day('2026-12-03');
    const target = day('2026-12-05');

    // The finger at y=80 of a 100px cell sits in the bottom (nocturna) half, where only
    // the paid, locked guardia is.
    vi.spyOn(source, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
    fire(source, 'touchstart', [touch(source, 100, 80)], [touch(source, 100, 80)]);
    await wait(320);
    pointTarget = target;
    fire(source, 'touchmove', [touch(source, 300, 80)], [touch(source, 300, 80)]);
    fire(source, 'touchend', [], [touch(source, 300, 80)]);

    // It explains the lock instead of offering to move the diurna above it.
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(store.getSnapshot().guardias.every((g) => g.date === '2026-12-03')).toBe(true);
  });

  it('a copy of the day follows the finger while the source day fades', async () => {
    const { day } = await renderCalendar();
    const source = day('2026-12-03');
    const target = day('2026-12-05');
    const ghost = () => document.querySelector<HTMLElement>('.sol-cal-drag-ghost');
    vi.spyOn(source, 'getBoundingClientRect').mockReturnValue(new DOMRect(60, 150, 100, 100));

    fire(source, 'touchstart', [touch(source, 100)], [touch(source, 100)]);
    expect(ghost()).toBeNull();
    await wait(320);
    expect(ghost()).not.toBeNull();
    expect(ghost()).toHaveAttribute('aria-hidden', 'true');
    expect(ghost()!.hasAttribute('data-date')).toBe(false);
    expect(ghost()!.querySelector('[data-date]')).toBeNull();
    expect(source).toHaveClass('is-drag-source');

    pointTarget = target;
    fire(source, 'touchmove', [touch(source, 300)], [touch(source, 300)]);
    // The copy sits centred above the fingertip so the finger does not hide it:
    // left = 300 - 100/2, top = 200 - (100 + 16).
    expect(ghost()!.style.transform).toBe('translate3d(250px, 84px, 0px)');
    expect(target).toHaveClass('is-drop-target');

    pointTarget = source;
    fire(source, 'touchmove', [touch(source, 100, 105)], [touch(source, 100, 105)]);
    expect(ghost()!.style.transform).toBe('translate3d(50px, 8px, 0px)');
    expect(source).not.toHaveClass('is-drop-target');
    expect(target).not.toHaveClass('is-drop-target');

    pointTarget = target;
    fire(source, 'touchend', [], [touch(source, 300)]);
    expect(ghost()).toBeNull();
    expect(source).not.toHaveClass('is-drag-source');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });
});

describe('hold a day and drag its guardia to another day (mouse)', () => {
  it('holding the button, dragging and letting go asks to move, without changing month', async () => {
    const { store, day } = await renderCalendar();
    const source = day('2026-12-03');
    const target = day('2026-12-05');
    const ghost = () => document.querySelector<HTMLElement>('.sol-cal-drag-ghost');

    fireEvent.pointerDown(source, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 100,
      clientY: 200,
    });
    await wait(320);
    expect(ghost()).not.toBeNull();
    expect(vibrate).toHaveBeenCalledTimes(1);

    pointTarget = target;
    fireEvent.pointerMove(window, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 300,
      clientY: 200,
    });
    expect(ghost()!.style.transform).toBe('translate3d(200px, 8px, 0px)');
    expect(target).toHaveClass('is-drop-target');
    const releaseDay = day('2026-12-06');
    pointTarget = releaseDay;
    fireEvent.pointerUp(releaseDay, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 350,
      clientY: 200,
    });

    expect(ghost()).toBeNull();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('¿Mover esta guardia?');
    // 200px sideways with the mouse would change month, but a carried guardia keeps December.
    expect(releaseDay).toBeInTheDocument();
    expect(target).not.toHaveClass('is-drop-target');
    expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar fecha' }));
    await waitFor(() => expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-06'));
  });

  it('Escape cancels an active mouse drag and ignores the click after release', async () => {
    const { day } = await renderCalendar();
    const source = day('2026-12-03');
    const target = day('2026-12-05');
    const grid = screen.getByRole('grid');

    fireEvent.pointerDown(source, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 100,
      clientY: 200,
    });
    await wait(320);
    expect(grid).toHaveClass('sol-cal-mouse-dragging');
    expect(source).toHaveClass('is-drag-source');
    expect(source).not.toHaveClass('is-drop-target');

    pointTarget = target;
    fireEvent.pointerMove(window, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 300,
      clientY: 200,
    });
    expect(target).toHaveClass('is-drop-target');

    expect(fireEvent.keyDown(window, { key: 'Escape' })).toBe(false);
    expect(grid).not.toHaveClass('sol-cal-mouse-dragging');
    expect(source).not.toHaveClass('is-drag-source');
    expect(target).not.toHaveClass('is-drop-target');
    expect(document.querySelector('.sol-cal-drag-ghost')).not.toBeInTheDocument();

    fireEvent.pointerUp(target, { pointerId: 1, pointerType: 'mouse', clientX: 300, clientY: 200 });
    expect(fireEvent.click(target, { detail: 1 })).toBe(false);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(target).toBeInTheDocument();
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('cancels a mouse drag when the pointer is cancelled outside the calendar', async () => {
    const { day } = await renderCalendar();
    const source = day('2026-12-03');
    const target = day('2026-12-05');
    const grid = screen.getByRole('grid');

    fireEvent.pointerDown(source, {
      pointerId: 2,
      pointerType: 'mouse',
      button: 0,
      clientX: 100,
      clientY: 200,
    });
    await wait(320);
    pointTarget = target;
    fireEvent.pointerMove(window, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 300,
      clientY: 200,
    });
    expect(target).toHaveClass('is-drop-target');

    fireEvent.pointerCancel(window, { pointerId: 2, pointerType: 'mouse' });
    expect(grid).not.toHaveClass('sol-cal-mouse-dragging');
    expect(source).not.toHaveClass('is-drag-source');
    expect(target).not.toHaveClass('is-drop-target');
    expect(document.querySelector('.sol-cal-drag-ghost')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('a quick mouse drag without holding still changes month', async () => {
    const { view, day } = await renderCalendar();
    const source = day('2026-12-03');

    fireEvent.pointerDown(source, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 300,
      clientY: 200,
    });
    fireEvent.pointerMove(window, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 120,
      clientY: 200,
    });
    fireEvent.pointerUp(source, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 200 });
    await wait(320);

    expect(document.querySelector('.sol-cal-drag-ghost')).toBeNull();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(view.container.querySelector('button[data-date="2027-01-15"]')).toBeInTheDocument(),
    );
  });
});

it('gives the ghost a visible edge in dark mode and disables its scale with reduced motion', () => {
  const styles = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');
  expect(styles).toMatch(/\[data-theme='dark'\] \.sol-cal-drag-ghost\s*\{[^}]*box-shadow:/);
  expect(styles).toMatch(
    /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.sol-cal-drag-ghost\s*\{\s*scale: 1;/,
  );
});
