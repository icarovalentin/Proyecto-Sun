// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';

// Regression: on mobile the calendar used to be pinned into a box that ended above the floating
// bottom navigation. The grid was cut inside that box and a solid strip of page background
// showed between it and the nav. The calendar must flow with the page and scroll under the
// floating nav instead, with no clipped inner box, whatever sits above it.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const TITLE_HEIGHT = 100;
const RAIL_HEIGHT = 80;

function mockLayout(bannerHeight: number) {
  vi.stubGlobal('innerHeight', 720);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    let top = 0;
    let height = 0;
    if (this.classList.contains('sol-cal-layout')) top = bannerHeight;
    if (this.classList.contains('sol-cal-title-wrap')) height = TITLE_HEIGHT;
    if (this.classList.contains('sol-cal-rail')) height = RAIL_HEIGHT;
    return {
      x: 0,
      y: top,
      left: 0,
      right: 390,
      width: 390,
      top,
      bottom: top + height,
      height,
      toJSON: () => ({}),
    };
  });
}

async function renderCalendar(bannerHeight: number) {
  mockLayout(bannerHeight);
  const db = new SunDatabase(`pinned-offset-${crypto.randomUUID()}`);
  const store = new SunStore({
    db,
    nativeBridge: null,
    nowDate: () => new Date('2026-12-03T12:00:00Z'),
  });
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'Ficticia',
    color: '#316EE9',
    rates: {
      diurna: { semana: 100, finde: null, feriado: null },
      nocturna: { semana: 200, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.saveGuardia(inst.id, { date: '2026-12-10', start: '07:00', end: '19:00' });
  const view = render(
    <SunProvider store={store} remote={null}>
      <main className="sol-main" style={{ paddingTop: '0px', paddingBottom: '128px' }}>
        {bannerHeight > 0 && <div role="alert">Sin conexión</div>}
        <CalendarioScreen initialPeriod="2026-12" onNavigate={() => {}} />
      </main>
      <nav className="sol-bottom-nav" style={{ position: 'fixed' }} />
    </SunProvider>,
  );
  const layout = await waitFor(() => {
    const element = view.container.querySelector<HTMLElement>('.sol-cal-layout');
    expect(element).not.toBeNull();
    return element!;
  });
  return { layout, db };
}

async function expectFlowsWithPage(bannerHeight: number) {
  const { layout, db } = await renderCalendar(bannerHeight);
  try {
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(layout.className.trim()).toBe('sol-cal-layout');
    expect(layout.getAttribute('style')).toBeNull();
    const body = layout.querySelector<HTMLElement>('.sol-cal-body');
    expect(body).not.toBeNull();
    expect(body!.getAttribute('style')).toBeNull();
    // EX-31: Sun, month and next guardia stay pinned together; the legend comes after the month.
    const top = layout.querySelector('.sol-cal-top')!;
    expect(top.querySelector('h1')).not.toBeNull();
    expect(top.querySelector('.sol-hero-card')).not.toBeNull();
    expect(top.contains(body)).toBe(false);
    expect(
      body!
        .querySelector('[role="grid"]')!
        .compareDocumentPosition(body!.querySelector('.sol-cal-legend')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  } finally {
    await db.delete();
  }
}

it('lets the calendar flow with the page when nothing sits above it', async () => {
  await expectFlowsWithPage(0);
});

it('lets the calendar flow with the page under a banner', async () => {
  await expectFlowsWithPage(140);
});
