import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');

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

describe('modo escuro: cores de estado legíveis (V11-2)', () => {
  const light = tokens(':root');
  const dark = { ...light, ...tokens("[data-theme='dark']") };

  it.each([
    ['claro', light],
    ['escuro', dark],
  ])('mantém o valor de salvar e o badge de 24h legíveis no tema %s', (_name, theme) => {
    expect(contrast(theme['sol-on-ink']!, theme['ink']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme['sol-ink']!, theme['card']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme['sol-ink']!, theme['bg']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('aplica os tokens no valor de salvar e nos estados do badge de 24h do Registro', () => {
    const registro = readFileSync(resolve(__dirname, '../src/screens/RegistroScreen.tsx'), 'utf8');
    expect(
      registro.match(/color: 'var\(--sol-on-ink\)'[^>]*>\s*\{formattedAmount\}/g),
    ).toHaveLength(2);
    expect(styles).toMatch(/\.sol-reg-save-fee\s*\{[^}]*color:\s*var\(--sol-on-ink\)/);
    expect(styles).toMatch(/\.sol-reg-24h-badge\s*\{[^}]*color:\s*var\(--sol-ink\)/);
    expect(styles).toMatch(/\.is-active \.sol-reg-24h-badge\s*\{[^}]*color:\s*var\(--sol-on-ink\)/);
  });

  it.each([
    ['ok-ink', 'ok-bg'],
    ['bad-ink', 'bad-bg'],
    ['amb-ink', 'amb-bg'],
    ['ok-ink', 'card'],
    ['ok-dark', 'card'],
    ['bad-ink', 'card'],
    ['bad-dark', 'card'],
    ['ink', 'card'],
    ['muted', 'card'],
  ])('--%s sobre --%s passa de 4,5:1', (ink, bg) => {
    expect(contrast(dark[ink]!, dark[bg]!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['ok-icon', 'ok-bg'],
    ['amb-icon', 'amb-bg'],
    ['bad', 'bad-bg'],
  ])('ícone %s sobre %s tem contraste de pelo menos 3:1', (icon, bg) => {
    expect(contrast(dark[icon]!, dark[bg]!)).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['claro', light],
    ['escuro', dark],
  ])('garante contraste da barra e do selo da meta de receita no tema %s', (_name, theme) => {
    expect(contrast(theme['sol-ink-badge']!, theme['track']!)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme['ok']!, theme['track']!)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme['sol-ink-badge']!, theme['sol-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme['ok-ink']!, theme['ok-bg']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('nenhum fundo de estado fica claro no escuro', () => {
    for (const bg of ['ok-bg', 'bad-bg', 'amb-bg', 'sol-bg']) {
      expect(luminance(dark[bg]!)).toBeLessThan(0.05);
    }
  });
});

describe('V11-4 statistics contrast', () => {
  const light = tokens(':root');
  const dark = { ...light, ...tokens("[data-theme='dark']") };

  it.each([
    ['light', light],
    ['dark', dark],
  ])('meets text contrast in %s mode', (_name, theme) => {
    expect(contrast(theme['ink']!, theme['soft']!)).toBeGreaterThanOrEqual(7);
    expect(contrast(theme['muted']!, theme['soft']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme['sol-ink-badge']!, theme['sol-bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(styles).toMatch(
      /\.sol-res-stats-item\s*\{[^}]*background: var\(--soft\);[^}]*color: var\(--muted\)/,
    );
    expect(styles).toMatch(/\.sol-res-stats-value\s*\{[^}]*color: var\(--ink\)/);
    expect(styles).toMatch(
      /\.sol-res-stats-share\s*\{[^}]*background: var\(--sol-bg\);[^}]*color: var\(--sol-ink-badge\)/,
    );
  });
});
