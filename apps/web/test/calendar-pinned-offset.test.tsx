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

// Regression: the shell can render an offline banner, a sync alert or pending drafts above
// the calendar. The pinned calendar used to size itself as if it started at the top of the
// page, so its bottom slid behind the fixed bottom navigation.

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

it('pins the calendar with no offset when nothing sits above it', async () => {
  const { layout, db } = await renderCalendar(0);
  try {
    await waitFor(() => expect(layout).toHaveClass('sol-cal-layout--pinned'));
    expect(layout.style.getPropertyValue('--sol-cal-offset')).toBe('');
  } finally {
    await db.delete();
  }
});

it('shrinks the pinned calendar by the height of a banner above it', async () => {
  const { layout, db } = await renderCalendar(140);
  try {
    await waitFor(() => expect(layout).toHaveClass('sol-cal-layout--pinned'));
    expect(layout.style.getPropertyValue('--sol-cal-offset')).toBe('140px');
  } finally {
    await db.delete();
  }
});

it('stops pinning when the banner leaves too little room for the calendar body', async () => {
  // 720 - 128 (nav reserve) - 300 (banner) - 180 (title + rail) = 112 px, under the 160 px floor.
  const { layout, db } = await renderCalendar(300);
  try {
    await waitFor(() => expect(layout.className).toContain('sol-cal-layout'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(layout).not.toHaveClass('sol-cal-layout--pinned');
  } finally {
    await db.delete();
  }
});
