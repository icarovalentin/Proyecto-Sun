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
  it('uses light Android status icons only while the dark welcome is visible', () => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    render(
      <SunProvider remote={null}>
        <OnboardingScreen onDone={() => {}} />
      </SunProvider>,
    );
    expect(SystemBars.setStyle).toHaveBeenCalledExactlyOnceWith({
      bar: SystemBarType.StatusBar,
      style: SystemBarsStyle.Dark,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));

    // Back to Sun's own (light) theme, not the phone's setting.
    expect(SystemBars.setStyle).toHaveBeenCalledTimes(2);
    expect(SystemBars.setStyle).toHaveBeenLastCalledWith({
      bar: SystemBarType.StatusBar,
      style: SystemBarsStyle.Light,
    });
  });

  it('uses vertical flow layout without fixed overlapping coordinates across viewports', () => {
    const html = renderToStaticMarkup(
      <SunProvider>
        <OnboardingScreen initialStep={1} onDone={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Paso 1 de 5');
    expect(html).toContain('data-testid="onb-welcome-hero"');
    expect(html).toContain('data-testid="onb-welcome-ring"');
    expect(html).toContain('data-testid="onb-welcome-brand"');
    expect(html).toContain('data-testid="onb-welcome-actions"');
    expect(html).toContain('Sun');
    expect(html).toContain('Empezar');
    expect(html).toContain('Cambiar');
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
