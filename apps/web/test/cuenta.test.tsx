import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SunApp } from '../src/App';
import {
  activeTabFor,
  isFullscreenRoute,
  parseHashRoute,
  showsFloatingAdd,
  type AppRoute,
} from '../src/routes';

describe('Cuenta screens (refs 16–18)', () => {
  it('registers entrar, recuperar and confirmar as fullscreen routes without "+" FAB', () => {
    const accountRoutes: AppRoute[] = ['entrar', 'recuperar', 'confirmar'];
    for (const r of accountRoutes) {
      expect(isFullscreenRoute(r)).toBe(true);
      expect(showsFloatingAdd(r)).toBe(false);
      expect(activeTabFor(r)).toBe('perfil');
      expect(parseHashRoute(`#/${r}`)).toBe(r);
    }
  });

  it('renders email sign-in and registration entry without Google or bottom nav', () => {
    const html = renderToStaticMarkup(<SunApp initialRoute="entrar" />);
    expect(html).not.toContain('class="sol-bottom-nav"');
    expect(html).toContain('Hola de nuevo');
    expect(html).not.toContain('Google');
    expect(html).toMatch(/autocomplete="email"/i);
    expect(html).toMatch(/autocomplete="current-password"/i);
    expect(html).toContain('¿Olvidaste tu contraseña?');
    expect(html).toContain('¿Primera vez? · Crear cuenta');
  });

  it('renders password recovery by email without Google instructions', () => {
    const html = renderToStaticMarkup(<SunApp initialRoute="recuperar" />);
    expect(html).not.toContain('class="sol-bottom-nav"');
    expect(html).toContain('Recuperá tu contraseña');
    expect(html).toContain('CORREO DE TU CUENTA');
    expect(html).not.toContain('Google');
    expect(html).toContain('Enviar enlace');
  });

  it('renders screen 18 (confirmar) with mail badge and resend action', () => {
    const html = renderToStaticMarkup(<SunApp initialRoute="confirmar" />);
    expect(html).not.toContain('class="sol-bottom-nav"');
    expect(html).toContain('Revisá tu correo');
    // Without an address there is no mailbox to open.
    expect(html).not.toContain('Abrir mi correo');
    expect(html).toContain('Reenviar el enlace');
    expect(html).toContain('Ya lo confirmé');
    expect(html).toContain('Cambiar el correo');
  });
});
