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
