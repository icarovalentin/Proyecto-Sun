import React from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { createTranslator } from '@sun/i18n';
import { SunStore } from '../../src/data/store';
import { SunProvider } from '../../src/data/SunContext';
import { CalendarioScreen } from '../../src/screens/CalendarioScreen';
import { AppShell } from '../../src/components/AppShell';
import '../../src/styles.css';

// Isolated browser fixture: all institutions, dates and amounts are fictitious.
const db = new SunDatabase(`sun:calendar-reflow-fixture-${crypto.randomUUID()}`);
const store = new SunStore({
  db,
  nativeBridge: null,
  nowDate: () => new Date('2026-12-03T12:00:00Z'),
});
await store.refresh();
const inst = await store.saveInstitution({
  name: 'Institución ficticia extraordinariamente larga de prueba',
  color: '#316EE9',
  rates: {
    diurna: { semana: 123456789, finde: null, feriado: null },
    nocturna: { semana: 200, finde: null, feriado: null },
  },
  times: DEFAULT_TIMES,
  diaPago: 10,
});
await store.saveGuardia(inst.id, { date: '2026-12-31', start: '07:00', end: '19:00' });
createRoot(document.getElementById('root')!).render(
  <SunProvider store={store} remote={null}>
    <AppShell route="calendario" onNavigate={() => {}} t={createTranslator('PY')}>
      <CalendarioScreen initialPeriod="2026-12" onNavigate={() => {}} />
    </AppShell>
  </SunProvider>,
);

/** Run in a real browser at 320×568; jsdom cannot measure layout. */
async function checkCalendarReflow() {
  if (window.innerWidth !== 320 || window.innerHeight !== 568) {
    throw new Error('Set the browser viewport to 320×568 before running this regression');
  }
  document.documentElement.style.zoom = '2';
  await document.fonts.ready;
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 250));
  await settle();
  const fits = (element: HTMLElement, label: string) => {
    if (element.scrollWidth > element.clientWidth) {
      throw new Error(`${label} overflows: ${element.scrollWidth} > ${element.clientWidth}`);
    }
    return `${element.scrollWidth}/${element.clientWidth}`;
  };
  const card = document.querySelector<HTMLElement>('.sol-hero-card');
  if (!card) throw new Error('Missing next shift card');
  const cardSize = fits(card, 'Next shift card');
  const results: Record<string, string> = { card: cardSize };
  for (const date of ['2026-12-31', '2026-12-30']) {
    const day = document.querySelector<HTMLButtonElement>(`button[data-date="${date}"]`);
    if (!day) throw new Error(`Missing day ${date}`);
    day.focus();
    day.click();
    await settle();
    const panel = document.querySelector<HTMLElement>('.sol-calendar-day-sheet');
    if (!panel) throw new Error(`Day panel did not open for ${date}`);
    results[date] = fits(panel, `Panel for ${date}`);
    for (const el of panel.querySelectorAll<HTMLElement>('h2, button, p, b, span')) {
      if (el.clientWidth > 0) fits(el, `Panel content ${el.textContent?.slice(0, 30)}`);
    }
    const close = [...panel.querySelectorAll('button')].find(
      (button) => button.textContent === 'Cerrar',
    );
    if (!close) throw new Error('Missing close action');
    close.focus();
    if (document.activeElement !== close) throw new Error('Close cannot receive focus');
    close.click();
    await settle();
    if (document.querySelector('.sol-calendar-day-sheet')) throw new Error('Panel did not close');
    if (document.activeElement !== day) throw new Error(`Focus did not return to ${date}`);
  }
  return results;
}
Object.assign(window, { checkCalendarReflow });
