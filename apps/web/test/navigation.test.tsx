import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SunApp } from '../src/App';
import { ClockDial, SplitDayCell } from '../src/components/SolsticioUI';
import {
  activeTabFor,
  BOTTOM_TABS,
  equiposInviteFromHash,
  isFullscreenRoute,
  parseHashRoute,
  showsFloatingAdd,
  type AppRoute,
} from '../src/routes';

describe('Solsticio navigation rules (§8)', () => {
  it('bottom bar has exact 5 tabs in order', () => {
    expect(BOTTOM_TABS).toEqual(['resumen', 'finanzas', 'calendario', 'equipos', 'perfil']);
  });

  it('floating "+" button is absent on all routes', () => {
    const routes: AppRoute[] = [
      'resumen',
      'finanzas',
      'calendario',
      'equipos',
      'perfil',
      'registro',
      'guardias',
      'lote',
      'institucion',
      'ajustes',
    ];
    for (const r of routes) {
      expect(showsFloatingAdd(r)).toBe(false);
    }
  });

  it('maps detail screens to parent tab and fullscreen layout', () => {
    expect(activeTabFor('guardias')).toBe('finanzas');
    expect(activeTabFor('lote')).toBe('finanzas');
    expect(activeTabFor('institucion')).toBe('perfil');
    expect(activeTabFor('ajustes')).toBe('perfil');
    expect(activeTabFor('registro')).toBe('calendario');

    expect(isFullscreenRoute('registro')).toBe(true);
    expect(isFullscreenRoute('lote')).toBe(true);
    expect(isFullscreenRoute('calendario')).toBe(false);
  });

  it('parses hash routes safely with calendario fallback', () => {
    expect(parseHashRoute('')).toBe('calendario');
    expect(parseHashRoute('#/finanzas')).toBe('finanzas');
    expect(parseHashRoute('#/desconocida')).toBe('calendario');
  });

  it('identifies valid and malformed invite fragments only on the Equipos route', () => {
    const token = 'a'.repeat(64);
    expect(parseHashRoute(`#/equipos?invite=${token}`)).toBe('equipos');
    expect(equiposInviteFromHash(`#/equipos?invite=${token}`)).toBe(token);
    expect(equiposInviteFromHash(`#/equipos?invite=${token}c`)).toBe('');
    expect(equiposInviteFromHash(`#/equipos?invite=${token}&invite=${token}`)).toBe('');
    expect(equiposInviteFromHash('#/equipos?invite=')).toBe('');
    expect(equiposInviteFromHash(`#/calendario?invite=${token}`)).toBeNull();
    expect(equiposInviteFromHash('#/equipos?other=1')).toBeNull();
  });

  it('omits the FAB and preserves navigation and desktop add', () => {
    const calHtml = renderToStaticMarkup(<SunApp initialRoute="calendario" />);
    expect(calHtml).not.toContain('class="sol-fab"');
    expect(calHtml).toContain('class="sol-sidebar-cta"');
    expect(calHtml).toContain('href="#/calendario" aria-current="page"');
    expect(calHtml).toContain('aria-label="Equipos · próximamente"');

    for (const tab of ['resumen', 'finanzas', 'equipos', 'perfil'] as const) {
      const html = renderToStaticMarkup(<SunApp initialRoute={tab} />);
      expect(html).not.toContain('aria-label="Registrar guardia"');
      expect(html).toContain(`href="#/${tab}" aria-current="page"`);
    }
  });

  it('renders fullscreen registro without bottom bar', () => {
    const html = renderToStaticMarkup(<SunApp initialRoute="registro" />);
    expect(html).not.toContain('class="sol-bottom-nav"');
    expect(html).toContain('aria-label="Cerrar"');
  });
});

describe('Solsticio core UI components', () => {
  it('renders SplitDayCell for diurna, nocturna, 24h and locked states', () => {
    const html = renderToStaticMarkup(
      <SplitDayCell
        size="calendar"
        topColor="#0F9D8A"
        bottomColor="#D6336C"
        dayNumber={8}
        isToday
        isHoliday
        locked
        showIcons
      />,
    );
    expect(html).toContain('is-today');
    expect(html).toContain('is-holiday');
    expect(html).toContain('#0F9D8A');
    expect(html).toContain('#D6336C');
    expect(html).toContain('sol-split-lock');
  });

  it('renders ClockDial conic gradient for diurna and nocturna', () => {
    const dayHtml = renderToStaticMarkup(<ClockDial mode="diurna" accentColor="#0F9D8A" />);
    const nightHtml = renderToStaticMarkup(<ClockDial mode="nocturna" accentColor="#D6336C" />);
    expect(dayHtml).toContain('105deg, #0F9D8A 105deg 285deg');
    expect(nightHtml).toContain('#D6336C 0deg 105deg');
  });
});
