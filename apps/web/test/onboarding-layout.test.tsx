import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createTranslator } from '@sun/i18n';
import { SunProvider } from '../src/data/SunContext';
import { OnboardingScreen } from '../src/screens/OnboardingScreen';

describe('Onboarding Step 1 responsive layout', () => {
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
