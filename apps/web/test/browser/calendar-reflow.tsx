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

/** Run in a real browser at 320×568 or 360×643; jsdom cannot measure layout. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 250));

function fits(element: HTMLElement, label: string) {
  if (element.scrollWidth > element.clientWidth) {
    throw new Error(`${label} overflows: ${element.scrollWidth} > ${element.clientWidth}`);
  }
  return `${element.scrollWidth}/${element.clientWidth}`;
}

async function checkCalendarReflow(zoom: 1 | 2 = 2) {
  if (!['320×568', '360×643'].includes(window.innerWidth + '×' + window.innerHeight)) {
    throw new Error(
      'Set the browser viewport to 320×568 or 360×643 before running this regression',
    );
  }
  document.documentElement.style.zoom = String(zoom);
  await document.fonts.ready;
  await settle();
  const numbers = [...document.querySelectorAll<HTMLElement>('.sol-cal-grid .sol-split-num')];
  if (
    numbers.map((number) => Number(number.textContent)).join() !==
    Array.from({ length: 31 }, (_, index) => index + 1).join()
  ) {
    throw new Error('Expected the 31 dates of December in grid order');
  }
  for (const number of numbers) {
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
      text.right > cellBox.right ||
      text.top < cellBox.top - 0.5 ||
      text.bottom > cellBox.bottom + 0.5
    ) {
      throw new Error('Date ' + number.textContent + ' is clipped in its cell');
    }
    cell.scrollIntoView({ block: 'center', behavior: 'instant' });
    const target = cell.getBoundingClientRect();
    if (
      !cell.contains(
        document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2),
      )
    ) {
      throw new Error(`Date ${number.textContent} is covered after scrolling into view`);
    }
  }
  const card = document.querySelector<HTMLElement>('.sol-hero-card');
  if (!card) throw new Error('Missing next shift card');
  const results: Record<string, string> = {
    card: zoom === 2 ? fits(card, 'Next shift card') : 'normal layout',
    dates: String(numbers.length),
  };
  const indicator = document.querySelector<HTMLElement>(
    'button[data-date="2026-12-31"] .sol-split-half[data-has-shift]',
  );
  if (!indicator || indicator.getBoundingClientRect().height === 0) {
    throw new Error('Missing shift indicator');
  }
  if (
    zoom === 2 &&
    indicator.getBoundingClientRect().top < numbers[30]!.getBoundingClientRect().bottom
  ) {
    throw new Error('Shift indicator is not below the number');
  }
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
      if (el.clientWidth > 0 && getComputedStyle(el).clipPath === 'none') {
        fits(el, `Panel content ${el.textContent?.slice(0, 30)}`);
      }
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
    const details = document.querySelector<HTMLElement>('.sol-cal-reflow-details');
    if (!details || (getComputedStyle(details).display !== 'none') !== (zoom === 2)) {
      throw new Error(`Incorrect detail visibility at ${zoom * 100}%`);
    }
    if (zoom === 2) {
      const grid = document.querySelector('.sol-cal-grid');
      if (!grid || details.getBoundingClientRect().top < grid.getBoundingClientRect().bottom) {
        throw new Error('Date details are not below the grid');
      }
      if (date.endsWith('31') && !details.textContent?.includes('07:00–19:00')) {
        throw new Error('Shift hours are missing from the details');
      }
      if (!details.querySelector('strong')?.textContent?.includes(date.slice(-2))) {
        throw new Error(`Details did not follow the selected date ${date}`);
      }
      results.details = fits(details, 'Date details');
    }
  }
  return results;
}

async function checkCalendarMonthPicker() {
  const picker = document.querySelector<HTMLButtonElement>('.sol-cal-month-picker');
  if (!picker) throw new Error('Missing month picker');
  picker.focus();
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
  return `fits; apply scrolls into view; cancel restores focus in ${focusDelay}ms`;
}
Object.assign(window, { checkCalendarReflow, checkCalendarMonthPicker });
