import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SunProvider } from '../src/data/SunContext';
import { OnboardingScreen } from '../src/screens/OnboardingScreen';

describe('Onboarding steps 4 and 5 (refs 19–20)', () => {
  it('uses 5 progress dots starting at step 1', () => {
    const html = renderToStaticMarkup(
      <SunProvider>
        <OnboardingScreen initialStep={1} onDone={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Paso 1 de 5');
  });

  it('renders step 4 (first shift preview) with Solsticio layout', () => {
    const html = renderToStaticMarkup(
      <SunProvider>
        <OnboardingScreen initialStep={4} onDone={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Paso 4 de 5');
    expect(html).toContain('Cargá tu próxima guardia');
    expect(html).toContain('VAS A GENERAR');
    expect(html).toContain('Diurna');
    expect(html).toContain('Nocturna');
    expect(html).toContain('Guardar y seguir');
    expect(html).toContain('Lo hago después');
  });

  it('renders step 5 (done screen) with mini week strip and calendar CTA', () => {
    const html = renderToStaticMarkup(
      <SunProvider>
        <OnboardingScreen initialStep={5} onDone={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Paso 5 de 5');
    expect(html).toContain('¡Todo listo!');
    expect(html).toContain('Ir al calendario');
  });
});
