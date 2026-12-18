import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = (path: string) => readFileSync(resolve(__dirname, '../src', path), 'utf8');
const styles = src('styles.css');

function tokens(selector: string): Record<string, string> {
  const start = styles.indexOf(`${selector} {`);
  const block = styles.slice(start, styles.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const match of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6});/g)) {
    const [, name, value] = match;
    if (name && value) out[name] = value.toLowerCase();
  }
  return out;
}

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe('modo escuro: texto sobre fundos de cor sólida (V11-2)', () => {
  const light = tokens(':root');
  const dark = { ...light, ...tokens("[data-theme='dark']") };

  it('no claro o texto continua branco, como no desenho', () => {
    expect(light['on-tone']).toBe('#ffffff');
  });

  it.each(['sol', 'bad', 'bad-dark', 'ok-icon', 'amb-icon', 'ink', 'amb-ink', 'ok-ink'])(
    'no escuro o texto sobre --%s passa de 4,5:1',
    (fill) => {
      expect(contrast(dark['on-tone']!, dark[fill]!)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each([
    'components/Overlays.tsx',
    'ui/amberNotice.tsx',
    'screens/FeriadosScreen.tsx',
    'screens/DatosScreens.tsx',
    'screens/RegistroScreen.tsx',
  ])('%s usa o token, não branco fixo, sobre as cores do tema', (file) => {
    const code = src(file);
    expect(code).toContain('var(--on-tone)');
    // Branco fixo logo depois de um fundo do tema fica ilegível no escuro.
    expect(code).not.toMatch(
      /background: '?var\(--(sol|bad|bad-dark|amb-icon)\)'?,\s*color: '#FFFFFF'/,
    );
  });
  it('keeps the shared billing action on the theme foreground', () => {
    expect(styles).toMatch(/\.sol-billing-alert-action\s*\{[^}]*color: var\(--on-tone\)/);
    for (const file of ['screens/FinanzasScreen.tsx', 'finanzas/FinanzasDesktop.tsx']) {
      expect(src(file)).not.toMatch(
        /background: '?var\(--(sol|bad|bad-dark|amb-icon)\)'?,\s*color: '#FFFFFF'/,
      );
    }
  });
});
