/** Official 8 institution colors from Solsticio (AEstilo.dc.html & AInstitucion.dc.html). */
export const INSTITUTION_COLORS = [
  { hex: '#0F9D8A', label: 'Verde agua' },
  { hex: '#D6336C', label: 'Fucsia' },
  { hex: '#2F6FED', label: 'Azul' },
  { hex: '#8A5CF5', label: 'Violeta' },
  { hex: '#C98A00', label: 'Mostaza' },
  { hex: '#4E8F2A', label: 'Verde' },
  { hex: '#E0532F', label: 'Coral' },
  { hex: '#3E3A4D', label: 'Grafito' },
] as const;

export type ThemeMode = 'claro' | 'oscuro' | 'auto';

/** Browser bar colours: the page background of each theme (Solsticio --bg). */
export const THEME_BAR_COLORS = { light: '#F6F1E7', dark: '#12111B' } as const;

const DARK_QUERY = '(prefers-color-scheme: dark)';

function setTheme(theme: 'light' | 'dark') {
  const root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = THEME_BAR_COLORS[theme];
}

/**
 * Applies the saved theme to the page. In "auto" it follows the phone's
 * setting while the app is open, so switching the phone to dark at night
 * switches the app too. Returns a cleanup that stops listening.
 */
export function applyThemeMode(mode: ThemeMode): () => void {
  if (mode === 'oscuro') {
    setTheme('dark');
    return () => {};
  }
  if (mode === 'claro' || typeof window.matchMedia !== 'function') {
    setTheme('light');
    return () => {};
  }
  const query = window.matchMedia(DARK_QUERY);
  const sync = () => setTheme(query.matches ? 'dark' : 'light');
  sync();
  // Test doubles and very old WebViews may lack the listener API.
  if (typeof query.addEventListener !== 'function') return () => {};
  query.addEventListener('change', sync);
  return () => query.removeEventListener('change', sync);
}
