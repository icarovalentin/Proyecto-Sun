/** Top-level 5 navigation tabs matching Main.dc.html & AEscritorio.dc.html. */
export type TabRoute = 'resumen' | 'finanzas' | 'calendario' | 'equipos' | 'perfil';

/** Full-screen / detail routes reached from the 5 main tabs or account flow. */
export type ScreenRoute =
  | 'registro'
  | 'guardia'
  | 'guardias'
  | 'lote'
  | 'institucion'
  | 'institucion-informe'
  | 'editar-perfil'
  | 'copia'
  | 'borrar-cuenta'
  | 'ajustes'
  | 'papelera'
  | 'entrar'
  | 'recuperar'
  | 'confirmar';

export type AppRoute = TabRoute | ScreenRoute;

export const BOTTOM_TABS: readonly TabRoute[] = [
  'resumen',
  'finanzas',
  'calendario',
  'equipos',
  'perfil',
];

export const SIDEBAR_TABS: readonly TabRoute[] = [
  'calendario',
  'resumen',
  'finanzas',
  'equipos',
  'perfil',
];

const PARENT_TAB: Record<AppRoute, TabRoute> = {
  resumen: 'resumen',
  finanzas: 'finanzas',
  guardias: 'finanzas',
  lote: 'finanzas',
  calendario: 'calendario',
  registro: 'calendario',
  guardia: 'calendario',
  equipos: 'equipos',
  perfil: 'perfil',
  institucion: 'perfil',
  'institucion-informe': 'perfil',
  'editar-perfil': 'perfil',
  copia: 'perfil',
  'borrar-cuenta': 'perfil',
  ajustes: 'perfil',
  papelera: 'perfil',
  entrar: 'perfil',
  recuperar: 'perfil',
  confirmar: 'perfil',
};

const FULLSCREEN_ROUTES = new Set<AppRoute>([
  'registro',
  'guardia',
  'lote',
  'institucion',
  'institucion-informe',
  'editar-perfil',
  'copia',
  'borrar-cuenta',
  'ajustes',
  'papelera',
  'entrar',
  'recuperar',
  'confirmar',
]);

/** Maps any route (including detail views) to its active navigation tab. */
export function activeTabFor(route: AppRoute): TabRoute {
  return PARENT_TAB[route];
}

/** Rule §8: the floating "+" button appears exclusively on Calendario. */
export function showsFloatingAdd(route: AppRoute): boolean {
  return route === 'calendario';
}

/** Detail screens render without the mobile bottom bar (e.g. Nueva guardia, Lote, Editar institución). */
export function isFullscreenRoute(route: AppRoute): boolean {
  return FULLSCREEN_ROUTES.has(route);
}

const VALID_ROUTES = new Set<string>(Object.keys(PARENT_TAB));

export function parseHashRoute(hash: string): AppRoute {
  const clean = hash.replace(/^#\/?/, '').split('?')[0] ?? '';
  return VALID_ROUTES.has(clean) ? (clean as AppRoute) : 'calendario';
}

export function routeHref(route: AppRoute): string {
  return `#/${route}`;
}
