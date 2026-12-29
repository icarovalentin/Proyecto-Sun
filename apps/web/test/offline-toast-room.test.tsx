// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createTranslator } from '@sun/i18n';
import { OfflineBanner } from '../src/components/SyncStates';

// Questão, 24/12: offline, with Ajustes scrolled to the end, the "Sin internet" toast covered
// almost all of "Cerrar sesión". While the toast is up, every page gets room at its end.

const t = createTranslator('PY', 'es-PY');
const root = () => document.documentElement;

afterEach(() => cleanup());

describe('espaço no fim da página com o aviso "Sin internet"', () => {
  it('enquanto o aviso aparece, as páginas ganham espaço acima dele; ao sair, volta ao normal', () => {
    const view = render(<OfflineBanner pendingChanges={2} t={t} />);
    expect(root().classList.contains('sun-offline')).toBe(true);
    // 120 px from the bottom, at least 52 px tall, and a 12 px gap.
    expect(root().style.getPropertyValue('--sun-offline-room')).toBe('184px');
    view.unmount();
    expect(root().classList.contains('sun-offline')).toBe(false);
    expect(root().style.getPropertyValue('--sun-offline-room')).toBe('');
  });

  it('a regra vale para todas as telas que rolam, inclusive as de tela cheia', () => {
    const css = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');
    const rule = css.slice(css.indexOf('html.sun-offline .sol-main,'));
    expect(rule).toContain('html.sun-offline .sol-main.sol-main--fullscreen');
    expect(rule).toContain('html.sun-offline .sol-main.sol-main--bare');
    expect(rule).toMatch(/padding-bottom:\s*max\(\s*calc\(var\(--sun-offline-room/);
    // The top label (22 px down, 28 px tall) no longer covers the start of the page.
    expect(rule).toMatch(/padding-top:\s*calc\(env\(safe-area-inset-top, 0px\) \+ 56px\)/);
  });
});
