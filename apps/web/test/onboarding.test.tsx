import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SunProvider } from '../src/data/SunContext';
import { OnboardingScreen } from '../src/screens/OnboardingScreen';

describe('Onboarding', () => {
  it('opens on the first of the 3 welcome pages', () => {
    const html = renderToStaticMarkup(
      <SunProvider>
        <OnboardingScreen initialStep={1} onDone={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Página 1 de 3');
  });

  it('requires email registration or sign-in in step 2 and removes guest skip option', () => {
    const html = renderToStaticMarkup(
      <SunProvider>
        <OnboardingScreen initialStep={2} onDone={() => {}} onOpenAccount={() => {}} />
      </SunProvider>,
    );
    expect(html).toMatch(/autocomplete="email"/i);
    expect(html).toMatch(/autocomplete="new-password"/i);
    expect(html).toContain('Crear cuenta');
    expect(html).toContain('Ya tengo cuenta · Entrar');
    expect(html).not.toContain('Seguir sin cuenta por ahora');
    expect(html).not.toContain('Google');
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
