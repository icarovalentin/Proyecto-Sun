import React from 'react';
import { createRoot } from 'react-dom/client';
import { createTranslator } from '@sun/i18n';
import { GestureDemoOverlay } from '../../src/demo/GestureDemoOverlay';
import '../../src/styles.css';

// Isolated browser harness: renders ONLY the demo overlay with synthetic fixtures (zero store/db).
createRoot(document.getElementById('root')!).render(
  <GestureDemoOverlay t={createTranslator('PY')} onClose={() => {}} onComplete={() => {}} />,
);

/** Run in a real browser at 320×568 or 375×812; jsdom cannot measure layout. */
async function checkGestureDemoReflow() {
  document.documentElement.style.zoom = '2';
  await document.fonts.ready;
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 120));
  const fits = (el: HTMLElement, label: string) => {
    if (el.scrollWidth > el.clientWidth + 1) {
      throw new Error(`${label} overflows: ${el.scrollWidth} > ${el.clientWidth}`);
    }
    return `${el.scrollWidth}/${el.clientWidth}`;
  };
  const results: Record<string, string> = {};
  for (let step = 1; step <= 6; step++) {
    await settle();
    const dialog = document.querySelector<HTMLElement>('[data-testid="gesture-demo-overlay"]');
    if (!dialog) throw new Error(`Missing demo dialog on step ${step}`);
    results[`step${step}`] = fits(dialog, `Step ${step}`);
    const nextBtn = dialog.querySelector<HTMLButtonElement>('footer button:last-child');
    if (!nextBtn) throw new Error(`Missing primary CTA on step ${step}`);
    if (step < 6) nextBtn.click();
  }
  return results;
}

Object.assign(window, { checkGestureDemoReflow });
