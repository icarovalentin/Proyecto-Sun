// @vitest-environment jsdom

import 'fake-indexeddb/auto';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@sun/i18n';
import { SunProvider } from '../src/data/SunContext';
import { OnboardingScreen } from '../src/screens/OnboardingScreen';

vi.mock('@capacitor/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@capacitor/core')>()),
  SystemBars: { setStyle: vi.fn(async () => {}) },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Onboarding Step 1 responsive layout', () => {
  it('keeps the Android status icons readable over the day and the night sky', () => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    const { unmount } = render(
      <SunProvider remote={null}>
        <OnboardingScreen onDone={() => {}} />
      </SunProvider>,
    );
    const bar = SystemBarType.StatusBar;
    expect(SystemBars.setStyle).toHaveBeenLastCalledWith({ bar, style: SystemBarsStyle.Light });

    // Turning the sun from 07:00 to 19:00 brings the night.
    const sun = screen.getByRole('slider');
    expect(sun).toHaveAttribute('aria-valuetext', '07:00 a 19:00, Diurna');
    for (let i = 0; i < 12; i++) fireEvent.keyDown(sun, { key: 'ArrowRight' });
    expect(sun).toHaveAttribute('aria-valuetext', '19:00 a 07:00, Nocturna');
    expect(SystemBars.setStyle).toHaveBeenLastCalledWith({ bar, style: SystemBarsStyle.Dark });

    // Back to Sun's own (light) theme, not the phone's setting.
    unmount();
    expect(SystemBars.setStyle).toHaveBeenLastCalledWith({ bar, style: SystemBarsStyle.Light });
  });

  it('each welcome page answers to touch, and only the visible one is reachable', () => {
    const open = vi.fn();
    render(
      <SunProvider remote={null}>
        <OnboardingScreen onDone={() => {}} onOpenAccount={open} />
      </SunProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Página 2 de 3' }));
    expect(screen.getByText('3 guardias · 36 h')).toBeInTheDocument();
    const half = screen.getAllByRole('button', { name: /Diurna$/ })[1]!;
    fireEvent.click(half);
    expect(half).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('4 guardias · 48 h')).toBeInTheDocument();
    expect(half.closest('section')).not.toHaveAttribute('inert');
    expect(screen.getByText('Sabé quién te debe.').closest('section')).toHaveAttribute('inert');

    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(open).toHaveBeenLastCalledWith('entrar');
    fireEvent.click(screen.getByRole('button', { name: /^Crear cuenta/ }));
    expect(open).toHaveBeenLastCalledWith('entrar', { createAccount: true });
  });

  it('uses vertical flow layout without fixed overlapping coordinates across viewports', () => {
    const html = renderToStaticMarkup(
      <SunProvider>
        <OnboardingScreen initialStep={1} onDone={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Página 1 de 3');
    expect(html).toContain('data-testid="onb-welcome-ring"');
    expect(html).toContain('data-testid="onb-welcome-brand"');
    expect(html).toContain('data-testid="onb-welcome-actions"');
    expect(html).toContain('Sun');
    expect(html).toContain('Crear cuenta');
    expect(html).toContain('Paraguay');
    // Fixed top:446 / bottom:34 collision coordinates must not return.
    expect(html).not.toContain('top:446px');
    expect(html).not.toContain('bottom:34px');
    // Hero appears cleanly before actions in DOM order and preserves locale text.
    expect(html.indexOf('data-testid="onb-welcome-brand"')).toBeLessThan(
      html.indexOf('data-testid="onb-welcome-actions"'),
    );
    expect(createTranslator('PY').t('onb.tagline')).toBe('Gestor de guardias');
    expect(createTranslator('BR').t('onb.tagline')).toBeTruthy();
  });
});
