import { EQUIPOS_ENABLED } from './features';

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
  | 'cambiar-clave'
  | 'ajustes'
  | 'feriados'
  | 'papelera'
  | 'entrar'
  | 'recuperar'
  | 'confirmar'
  | 'recalculacao'
  | 'sobre'
  | 'plan';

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
  'cambiar-clave': 'perfil',
  ajustes: 'perfil',
  feriados: 'perfil',
  papelera: 'perfil',
  entrar: 'perfil',
  recuperar: 'perfil',
  confirmar: 'perfil',
  recalculacao: 'finanzas',
  sobre: 'perfil',
  plan: 'perfil',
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
  'cambiar-clave',
  'ajustes',
  'feriados',
  'papelera',
  'entrar',
  'recuperar',
  'confirmar',
  'recalculacao',
  'sobre',
  'plan',
]);

/** Maps any route (including detail views) to its active navigation tab. */
export function activeTabFor(route: AppRoute): TabRoute {
  return PARENT_TAB[route];
}

/** The floating add button is no longer displayed. */
export function showsFloatingAdd(route: AppRoute): boolean {
  void route;
  return false;
}

/** Detail screens render without the mobile bottom bar (e.g. Nueva guardia, Lote, Editar institución). */
const ACCOUNT_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([
  'entrar',
  'recuperar',
  'confirmar',
]);

/** Sign-in, password recovery and e-mail confirmation: shown before there is an open account. */
export function isAccountRoute(route: AppRoute): boolean {
  return ACCOUNT_ROUTES.has(route);
}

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

export const equiposV2Enabled = EQUIPOS_ENABLED;

export function equiposInviteFromHash(hash: string): string | null {
  if (parseHashRoute(hash) !== 'equipos') return null;
  const queryStart = hash.indexOf('?');
  if (queryStart < 0) return null;
  const invites = new URLSearchParams(hash.slice(queryStart + 1)).getAll('invite');
  if (invites.length === 0) return null;
  const [token] = invites;
  return invites.length === 1 && token && /^[0-9a-f]{64}$/.test(token) ? token : '';
}

/** Empty string signals a malformed invite; null means there was no invite in the route. */
export function takeEquiposInviteFromUrl(): string | null {
  const token = equiposInviteFromHash(window.location.hash);
  if (token !== null) window.history.replaceState(window.history.state, '', routeHref('equipos'));
  return token;
}
