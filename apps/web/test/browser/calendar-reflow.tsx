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
  const numbers = [...document.querySelectorAll<HTMLElement>('.sol-cal-grid .sol-split-num')];
  const twoDigitNumbers = numbers.filter((number) => /^\d{2}$/.test(number.textContent ?? ''));
  if (twoDigitNumbers.length < 20) throw new Error('Expected two-digit calendar days');
  for (const number of twoDigitNumbers) {
    const cell = number.closest<HTMLElement>('.sol-split');
    if (!cell) throw new Error('Missing day cell');
    const range = document.createRange();
    range.selectNodeContents(number);
    const text = range.getBoundingClientRect();
    const box = number.getBoundingClientRect();
    const cellBox = cell.getBoundingClientRect();
    if (
      text.left < box.left - 0.5 ||
      text.right > box.right + 0.5 ||
      text.left < cellBox.left ||
      text.right > cellBox.right
    ) {
      throw new Error('Date ' + number.textContent + ' is clipped in its cell');
    }
  }
  const card = document.querySelector<HTMLElement>('.sol-hero-card');
  if (!card) throw new Error('Missing next shift card');
  const cardSize = fits(card, 'Next shift card');
  const results: Record<string, string> = {
    card: cardSize,
    twoDigitDates: String(twoDigitNumbers.length),
  };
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
    const closeStarted = performance.now();
    while (
      document.querySelector('.sol-calendar-day-sheet') &&
      performance.now() - closeStarted < 2000
    ) {
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    }
    if (document.querySelector('.sol-calendar-day-sheet')) throw new Error('Panel did not close');
    if (document.activeElement !== day) throw new Error(`Focus did not return to ${date}`);
  }
  const picker = document.querySelector<HTMLButtonElement>('.sol-cal-month-picker');
  if (!picker) throw new Error('Missing month picker');
  picker.click();
  await settle();
  const dialog = document.querySelector<HTMLDialogElement>('.sol-month-dialog');
  if (!dialog) throw new Error('Month dialog did not open');
  fits(dialog, 'Month dialog');
  const bounds = dialog.getBoundingClientRect();
  if (bounds.left < 0 || bounds.right > document.documentElement.clientWidth + 0.5) {
    throw new Error('Month dialog is outside viewport');
  }
  for (const element of dialog.querySelectorAll<HTMLElement>('h2, label, select, input, button')) {
    fits(element, `Month dialog content ${element.textContent?.slice(0, 30)}`);
    const rect = element.getBoundingClientRect();
    if (rect.left < bounds.left || rect.right > bounds.right + 0.5) {
      throw new Error(`Month dialog content is clipped: ${element.textContent}`);
    }
  }
  const apply = dialog.querySelector<HTMLButtonElement>('button[type="submit"]');
  const cancel = dialog.querySelector<HTMLButtonElement>('button.sol-month-cancel');
  if (!apply || !cancel) throw new Error('Missing month dialog actions');
  apply.scrollIntoView({ block: 'nearest' });
  const applyRect = apply.getBoundingClientRect();
  if (applyRect.bottom > bounds.bottom + 0.5 || applyRect.top < bounds.top - 0.5) {
    throw new Error('Month apply action cannot be scrolled into view');
  }
  cancel.click();
  const started = performance.now();
  while (document.activeElement !== picker && performance.now() - started < 2000) {
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
  const focusDelay = Math.round(performance.now() - started);
  if (document.activeElement !== picker) {
    throw new Error(`Month picker focus did not return within 2000ms (elapsed ${focusDelay}ms)`);
  }
  results.dialog = `fits; apply scrolls into view; cancel restores focus in ${focusDelay}ms`;
  return results;
}
Object.assign(window, { checkCalendarReflow });
