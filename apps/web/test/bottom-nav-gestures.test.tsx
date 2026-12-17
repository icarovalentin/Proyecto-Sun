// @vitest-environment jsdom
/**
 * Bottom bar contract: the five destination pill plus its horizontal swipe gesture.
 *
 * These are characterization tests: they pin the behaviour production has today, so a later
 * change cannot silently alter navigation, cancellation or announcement semantics.
 *
 * jsdom ships neither `Touch` nor `TouchEvent`, so the two shims below build real DOM touch
 * events. They carry `clientX/clientY`, `touches` and `changedTouches` the same way a browser
 * does, which is what ScreenSwipeRegion actually reads.
 */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { createTranslator } from '@sun/i18n';
import { useState } from 'react';
import { AppShell } from '../src/components/AppShell';
import { indicatorShift } from '../src/components/ScreenSwipeRegion';
import { BOTTOM_TABS, type AppRoute } from '../src/routes';

class FakeTouch {
  identifier: number;
  target: EventTarget;
  clientX: number;
  clientY: number;
  constructor(init: { identifier: number; target: EventTarget; clientX: number; clientY: number }) {
    this.identifier = init.identifier;
    this.target = init.target;
    this.clientX = init.clientX;
    this.clientY = init.clientY;
  }
}

class FakeTouchEvent extends Event {
  touches: FakeTouch[];
  changedTouches: FakeTouch[];
  constructor(type: string, init: { touches?: FakeTouch[]; changedTouches?: FakeTouch[] }) {
    super(type, { bubbles: true, cancelable: true });
    this.touches = init.touches ?? [];
    this.changedTouches = init.changedTouches ?? [];
  }
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).Touch = FakeTouch;
  (globalThis as Record<string, unknown>).TouchEvent = FakeTouchEvent;
});

afterEach(() => {
  cleanup();
});

/** Records every navigation the shell performs, in order. */
const navigations: AppRoute[] = [];

function Shell({ start }: { start: AppRoute }) {
  const [route, setRoute] = useState<AppRoute>(start);
  const t = createTranslator('PY');
  return (
    <AppShell
      route={route}
      onNavigate={(next) => {
        navigations.push(next);
        setRoute(next);
      }}
      t={t}
      equiposAvailable={false}
    >
      <h1>Pantalla {route}</h1>
      <button type="button" className="outside">
        fuera
      </button>
      <button type="button" className="other">
        otro
      </button>
    </AppShell>
  );
}

const BAR_BOX = {
  left: 0,
  top: 600,
  width: 320,
  height: 70,
  right: 320,
  bottom: 670,
  x: 0,
  y: 600,
};

function setup(start: AppRoute = 'calendario') {
  navigations.length = 0;
  const view = render(<Shell start={start} />);
  const bar = view.container.querySelector<HTMLElement>('.sol-bottom-nav')!;
  const panel = view.container.querySelector<HTMLElement>('.sol-screen-swipe-panel')!;
  bar.getBoundingClientRect = () => BAR_BOX as DOMRect;
  Object.defineProperty(panel, 'clientWidth', { value: BAR_BOX.width, configurable: true });
  Object.defineProperty(bar, 'clientWidth', { value: BAR_BOX.width, configurable: true });
  Object.defineProperty(window, 'innerWidth', { value: BAR_BOX.width, configurable: true });
  return { view, bar, panel };
}

function touchAt(x: number, y = 630, identifier = 1) {
  return new FakeTouch({ identifier, target: document.body, clientX: x, clientY: y });
}

function dispatch(
  bar: HTMLElement,
  type: string,
  touches: FakeTouch[],
  changed: FakeTouch[],
  time: number,
) {
  const event = new FakeTouchEvent(type, { touches, changedTouches: changed });
  Object.defineProperty(event, 'timeStamp', { value: time });
  bar.dispatchEvent(event);
  return event.defaultPrevented;
}

/** One horizontal drag leftwards: 240px to 100px, 100ms. Comfortably above both thresholds. */
function swipeLeft(bar: HTMLElement) {
  const start = touchAt(240);
  const moved = touchAt(100);
  const released = touchAt(100);
  const started = dispatch(bar, 'touchstart', [start], [start], 0);
  const movedPrevented = dispatch(bar, 'touchmove', [moved], [moved], 50);
  const endedPrevented = dispatch(bar, 'touchend', [], [released], 100);
  return { started, movedPrevented, endedPrevented };
}

/** Waits past the 180ms settle animation so the deferred navigation has had its chance. */
const settle = (ms = 350) => new Promise((resolve) => setTimeout(resolve, ms));

describe('bottom bar structure', () => {
  it('renders exactly the five destinations in order, with Calendario in the raised centre slot', () => {
    const { bar } = setup();
    const links = Array.from(bar.querySelectorAll('a'));
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      BOTTOM_TABS.map((tab) => `#/${tab}`),
    );

    const centre = links[2]!;
    expect(centre.className).toContain('sol-nav-center');
    expect(centre.querySelector('.sol-nav-center-orb')).not.toBeNull();
  });

  it('keeps Equipos locked and still focusable, with the lock described in its accessible name', () => {
    const { bar } = setup();
    const equipos = bar.querySelector<HTMLAnchorElement>('a[href="#/equipos"]')!;
    expect(equipos.className).toContain('is-locked');
    expect(equipos).toHaveAttribute('aria-label', 'Equipos · próximamente');
    expect(equipos).not.toHaveAttribute('aria-disabled');
    expect(equipos.querySelector('.sol-nav-lock-badge')).toHaveAttribute('aria-hidden', 'true');
  });

  it('marks only the active destination with aria-current and keeps every label visible', () => {
    const { bar } = setup('finanzas');
    const current = Array.from(bar.querySelectorAll('[aria-current="page"]'));
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute('href', '#/finanzas');

    for (const link of Array.from(bar.querySelectorAll('a'))) {
      expect(link.textContent?.trim()).not.toBe('');
    }
  });

  it('exposes the swipe announcement as a polite status region', () => {
    const { view } = setup();
    const live = view.container.querySelector('.sol-screen-swipe-live')!;
    expect(live).toHaveAttribute('role', 'status');
    expect(live).toHaveAttribute('aria-live', 'polite');
  });
});

describe('tap and keyboard equivalence', () => {
  it('navigates once per click on a destination', () => {
    const { bar } = setup();
    fireEvent.click(bar.querySelector('a[href="#/finanzas"]')!);
    expect(navigations).toEqual(['finanzas']);
  });

  it('navigates through the anchor href, so keyboard activation uses the same path', () => {
    const { bar } = setup();
    const perfil = bar.querySelector<HTMLAnchorElement>('a[href="#/perfil"]')!;
    expect(perfil.getAttribute('href')).toBe('#/perfil');
    fireEvent.click(perfil);
    expect(navigations).toEqual(['perfil']);
  });
});

describe('horizontal swipe', () => {
  it('commits one navigation to the adjacent destination', async () => {
    const { bar } = setup('calendario');
    swipeLeft(bar);
    await settle();
    expect(navigations).toEqual(['equipos']);
  });

  it('suppresses the browser click that follows a committed swipe', () => {
    const { bar } = setup('calendario');
    const { endedPrevented } = swipeLeft(bar);
    expect(endedPrevented).toBe(true);
  });

  it('does not wrap: a swipe rightwards from the first destination stays put', async () => {
    const { bar } = setup('resumen');
    const start = touchAt(100);
    const moved = touchAt(240);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    dispatch(bar, 'touchend', [], [moved], 100);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('ignores a short slow drag that falls under both thresholds', async () => {
    const { bar } = setup('calendario');
    const start = touchAt(200);
    const moved = touchAt(180);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    dispatch(bar, 'touchend', [], [moved], 400);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('yields to a vertical drag so content keeps scrolling', async () => {
    const { bar } = setup('calendario');
    const start = touchAt(200, 630);
    const moved = touchAt(204, 700);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    dispatch(bar, 'touchend', [], [moved], 100);
    await settle();
    expect(navigations).toEqual([]);
  });
});

describe('active-tab mark on the bar', () => {
  const translateOf = (bar: HTMLElement) => {
    const mark = bar.querySelector<HTMLElement>('.sol-nav-swipe-indicator')!;
    const match = /translateX\((-?[\d.]+)px\)/.exec(mark.style.transform);
    return match ? Number(match[1]) : 0;
  };

  it('walks toward the tab that arrives while the finger drags leftwards', () => {
    const { bar } = setup('calendario');
    const start = touchAt(240);
    const moved = touchAt(100);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    // Leftwards brings Equipos, the tab to the right of Calendario: the mark moves right.
    expect(translateOf(bar)).toBeGreaterThan(0);
  });

  it('walks toward the tab that arrives while the finger drags rightwards', () => {
    const { bar } = setup('calendario');
    const start = touchAt(100);
    const moved = touchAt(240);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    // Rightwards brings Finanzas, the tab to the left: the mark moves left.
    expect(translateOf(bar)).toBeLessThan(0);
  });

  it('lands exactly on the next tab when the swipe commits', () => {
    const { bar } = setup('calendario');
    swipeLeft(bar);
    expect(translateOf(bar)).toBeCloseTo(BAR_BOX.width / 5);
  });

  it('moves one tab per full screen, against the screen', () => {
    expect(indicatorShift(-320, 320, 320)).toBeCloseTo(64);
    expect(indicatorShift(160, 320, 320)).toBeCloseTo(-32);
    expect(indicatorShift(0, 320, 320)).toBe(0);
    expect(indicatorShift(-100, 0, 320)).toBe(0);
  });
});

describe('cancellation', () => {
  it('navigates nowhere when the gesture is cancelled by the system', async () => {
    const { bar } = setup('calendario');
    const start = touchAt(240);
    const moved = touchAt(100);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    dispatch(bar, 'touchcancel', [], [moved], 100);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('cancels when a second finger joins, and the next independent tap still works', async () => {
    const { bar } = setup('calendario');
    const first = touchAt(240, 630, 1);
    const moved = touchAt(100, 630, 1);
    const second = touchAt(190, 630, 2);
    dispatch(bar, 'touchstart', [first], [first], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    dispatch(bar, 'touchstart', [moved, second], [second], 60);
    dispatch(bar, 'touchend', [second], [moved], 80);
    dispatch(bar, 'touchend', [], [second], 100);
    await settle();
    expect(navigations).toEqual([]);

    fireEvent.click(bar.querySelector('a[href="#/perfil"]')!);
    expect(navigations).toEqual(['perfil']);
  });

  it('cancels while a modal dialog is open', async () => {
    const { bar } = setup('calendario');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    try {
      swipeLeft(bar);
      await settle();
      expect(navigations).toEqual([]);
      expect(document.querySelector('[role="dialog"]')).toBe(dialog);
    } finally {
      dialog.remove();
    }
  });

  it('cancels while the page holds unsaved form data', async () => {
    const { bar } = setup('calendario');
    const input = document.createElement('input');
    input.value = 'sin guardar';
    document.body.append(input);
    try {
      swipeLeft(bar);
      await settle();
      expect(navigations).toEqual([]);
      expect(input.value).toBe('sin guardar');
    } finally {
      input.remove();
    }
  });
});

describe('focus changes during the gesture', () => {
  it('cancels when focus moves outside the bar before the finger is released', async () => {
    const { view, bar } = setup('calendario');
    const other = view.container.querySelector<HTMLButtonElement>('button.outside')!;
    const start = touchAt(240);
    const moved = touchAt(100);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    other.focus();
    dispatch(bar, 'touchend', [], [moved], 100);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('keeps navigating when focus lands on the bar, which is the normal result of tapping a link', async () => {
    const { bar } = setup('calendario');
    const start = touchAt(240);
    const moved = touchAt(100);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    bar.querySelector<HTMLAnchorElement>('a[href="#/equipos"]')!.focus();
    dispatch(bar, 'touchend', [], [moved], 100);
    await settle();
    expect(navigations).toEqual(['equipos']);
  });

  it('stays cancelled when focus leaves and comes back to where it started', async () => {
    const { view, bar } = setup('calendario');
    const origin = view.container.querySelector<HTMLButtonElement>('button.outside')!;
    const other = view.container.querySelector<HTMLButtonElement>('button.other')!;
    origin.focus();
    expect(document.activeElement).toBe(origin);
    const start = touchAt(240);
    const moved = touchAt(100);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    other.focus();
    origin.focus();
    expect(document.activeElement).toBe(origin);
    dispatch(bar, 'touchend', [], [moved], 100);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('cancels when focus swaps between bar items before the release', async () => {
    const { bar } = setup('calendario');
    bar.querySelector<HTMLAnchorElement>('a[href="#/calendario"]')!.focus();
    const start = touchAt(240);
    const moved = touchAt(100);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    bar.querySelector<HTMLAnchorElement>('a[href="#/perfil"]')!.focus();
    dispatch(bar, 'touchend', [], [moved], 100);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('cancels when focus moves while the settle animation runs', async () => {
    const { view, bar } = setup('calendario');
    const other = view.container.querySelector<HTMLButtonElement>('button.outside')!;
    swipeLeft(bar);
    other.focus();
    await settle();
    expect(navigations).toEqual([]);
  });

  it('cancels when focus is dropped to the page body before the release', async () => {
    const { bar } = setup('calendario');
    const origin = bar.querySelector<HTMLAnchorElement>('a[href="#/calendario"]')!;
    origin.focus();
    const start = touchAt(240);
    const moved = touchAt(100);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    origin.blur();
    expect(document.activeElement).toBe(document.body);
    dispatch(bar, 'touchend', [], [moved], 100);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('cancels when focus is dropped to the body and restored during the settle animation', async () => {
    const { bar } = setup('calendario');
    const origin = bar.querySelector<HTMLAnchorElement>('a[href="#/calendario"]')!;
    origin.focus();
    swipeLeft(bar);
    origin.blur();
    origin.focus();
    expect(document.activeElement).toBe(origin);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('cancels when an outside anchor drops focus to the body and returns before release', async () => {
    const { view, bar } = setup('calendario');
    const origin = view.container.querySelector<HTMLButtonElement>('button.outside')!;
    origin.focus();
    const start = touchAt(240);
    const moved = touchAt(100);
    dispatch(bar, 'touchstart', [start], [start], 0);
    dispatch(bar, 'touchmove', [moved], [moved], 50);
    origin.blur();
    expect(document.activeElement).toBe(document.body);
    origin.focus();
    expect(document.activeElement).toBe(origin);
    dispatch(bar, 'touchend', [], [moved], 100);
    await settle();
    expect(navigations).toEqual([]);
  });

  it('cancels when an outside anchor drops focus to the body and returns during settle', async () => {
    const { view, bar } = setup('calendario');
    const origin = view.container.querySelector<HTMLButtonElement>('button.outside')!;
    origin.focus();
    swipeLeft(bar);
    origin.blur();
    expect(document.activeElement).toBe(document.body);
    origin.focus();
    expect(document.activeElement).toBe(origin);
    await settle();
    expect(navigations).toEqual([]);
  });
});

describe('announcement', () => {
  it('marks the status region atomic so each change is read out whole', () => {
    const { view } = setup();
    expect(view.container.querySelector('.sol-screen-swipe-live')).toHaveAttribute(
      'aria-atomic',
      'true',
    );
  });
});
