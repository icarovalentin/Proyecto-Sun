import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = (path: string) =>
  readFileSync(resolve(__dirname, '../src', path), 'utf8').replace(/\r\n/g, '\n');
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

describe('modo escuro: botões laranja e vermelho e avisos de sincronização (V11-2)', () => {
  const light = tokens(':root');
  const dark = { ...light, ...tokens("[data-theme='dark']") };

  it.each([
    ['claro', light],
    ['escuro', dark],
  ])('texto dos botões sólidos passa de 4,5:1 no tema %s', (_name, t) => {
    expect(contrast(t['on-sol']!, t['sol']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['on-bad']!, t['bad-dark']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('ícones de alerta sobre o vermelho passam de 3:1 no escuro', () => {
    expect(contrast(dark['on-bad']!, dark['bad']!)).toBeGreaterThanOrEqual(3);
    expect(styles).toContain("[data-theme='dark'] .sol-gf-overdue-icon {\n  color: var(--on-bad);");
  });

  it('o fundo dos avisos de sincronização continua escuro no tema escuro', () => {
    expect(luminance(dark['hero-bg']!)).toBeLessThan(0.05);
    expect(contrast('#f6f1e7', dark['hero-bg']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('os botões e avisos usam os tokens, não cores fixas', () => {
    const overlays = src('components/Overlays.tsx');
    expect(overlays).toContain("sun: { background: 'var(--sol)', color: 'var(--on-sol)'");
    expect(overlays).toContain("bad: { background: 'var(--bad-dark)', color: 'var(--on-bad)'");
    expect(src('components/SyncStates.tsx')).not.toContain(
      "background: 'var(--ink)',\n          color: '#FFB27A'",
    );
  });
});

it.each([':root', "[data-theme='dark']"])('keeps rest alerts readable in %s', (selector) => {
  const palette = { ...tokens(':root'), ...tokens(selector) };
  expect(contrast(palette['amb-ink']!, palette['amb-bg']!)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(palette['on-tone']!, palette['amb-ink']!)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(palette['on-tone']!, palette['amb-icon']!)).toBeGreaterThanOrEqual(3);
});
