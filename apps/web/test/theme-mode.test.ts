// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_BAR_COLORS, applyThemeMode } from '../src/theme';

type Listener = () => void;

function fakeSystemTheme(initialDark: boolean) {
  const listeners = new Set<Listener>();
  const query = {
    matches: initialDark,
    addEventListener: (_: 'change', fn: Listener) => listeners.add(fn),
    removeEventListener: (_: 'change', fn: Listener) => listeners.delete(fn),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  );
  return {
    listeners,
    switchTo(dark: boolean) {
      query.matches = dark;
      listeners.forEach((fn) => fn());
    },
  };
}

describe('applyThemeMode (modo escuro, V11-2)', () => {
  beforeEach(() => {
    document.head.innerHTML = '<meta name="theme-color" content="#F6F1E7" />';
    delete document.documentElement.dataset.theme;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const theme = () => document.documentElement.dataset.theme;
  const bar = () =>
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content ?? '';

  it('oscuro pinta a página e a barra do navegador de escuro', () => {
    fakeSystemTheme(false);
    applyThemeMode('oscuro');
    expect(theme()).toBe('dark');
    expect(bar()).toBe(THEME_BAR_COLORS.dark);
  });

  it('claro ignora o celular em modo escuro', () => {
    fakeSystemTheme(true);
    applyThemeMode('claro');
    expect(theme()).toBe('light');
    expect(bar()).toBe(THEME_BAR_COLORS.light);
  });

  it('auto acompanha o celular enquanto o app está aberto', () => {
    const system = fakeSystemTheme(false);
    const stop = applyThemeMode('auto');
    expect(theme()).toBe('light');

    system.switchTo(true);
    expect(theme()).toBe('dark');
    expect(bar()).toBe(THEME_BAR_COLORS.dark);

    system.switchTo(false);
    expect(theme()).toBe('light');

    stop();
    expect(system.listeners.size).toBe(0);
    system.switchTo(true);
    expect(theme()).toBe('light');
  });

  it('trocar de auto para claro para de ouvir o celular', () => {
    const system = fakeSystemTheme(false);
    const stop = applyThemeMode('auto');
    stop();
    applyThemeMode('claro');
    system.switchTo(true);
    expect(theme()).toBe('light');
  });
});
