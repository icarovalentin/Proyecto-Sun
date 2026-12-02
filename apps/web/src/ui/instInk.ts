import type { CSSProperties } from 'react';

/**
 * Darker text tone of an institution colour, as used for institution names
 * on light cards (07-resumen.html: #0F9D8A → #0B7A6B, #D6336C → #B0215A,
 * #2F6FED → #1F55C9). Colours without a reference value are darkened the same way.
 * In dark mode the `.sol-inst-ink` rule switches back to the raw colour.
 */
const INK: Record<string, string> = {
  '#0F9D8A': '#0B7A6B',
  '#D6336C': '#B0215A',
  '#2F6FED': '#1F55C9',
};

export function instInk(color: string): string {
  return INK[color.toUpperCase()] ?? `color-mix(in srgb, ${color} 78%, #000)`;
}

export function instInkStyle(color: string): CSSProperties {
  return { color: instInk(color), ['--inst-c' as string]: color } as CSSProperties;
}
