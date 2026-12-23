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

describe('V11-2 lote 2: seletor, sobreposições e feriados', () => {
  const light = tokens(':root');
  const dark = { ...light, ...tokens("[data-theme='dark']") };

  it.each([
    ['claro', light],
    ['escuro', dark],
  ])('mantém estados do seletor e contorno de feriado legíveis no tema %s', (_name, theme) => {
    expect(contrast(theme['ink']!, theme['track']!)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme['on-tone']!, theme['ok']!)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme['sol-ink']!, theme['soft']!)).toBeGreaterThanOrEqual(3);
  });

  it('vincula o seletor ao estado ARIA e a borda de feriado ao token Solsticio', () => {
    // The AVISOS switches moved to the shared ReminderSwitches block (V11-1).
    const settings = readFileSync(
      resolve(__dirname, '../src/reminders/RemindersSettings.tsx'),
      'utf8',
    );
    const registro = readFileSync(resolve(__dirname, '../src/screens/RegistroScreen.tsx'), 'utf8');
    expect(settings).toMatch(/role="switch"\s+aria-checked=\{on\}[\s\S]*?className="sol-switch"/);
    expect(styles).toMatch(/\.sol-switch\s*\{[^}]*background: var\(--track\)/);
    expect(styles).toMatch(/\.sol-switch-knob\s*\{[^}]*background: var\(--ink\)/);
    expect(styles).toMatch(/\.sol-switch\[aria-checked='true'\]\s*\{[^}]*background: var\(--ok\)/);
    expect(styles).toMatch(
      /\.sol-switch\[aria-checked='true'\] \.sol-switch-knob\s*\{[^}]*background: var\(--on-tone\)/,
    );
    expect(registro).toContain("!active && isHolidayDay ? '1.5px solid var(--sol-ink)'");
    expect(registro).not.toContain('--sun-soft');
  });

  it('aplica borda e sombra nas superfícies e reserva o scrim para modais', () => {
    const overlays = readFileSync(resolve(__dirname, '../src/components/Overlays.tsx'), 'utf8');
    const registro = readFileSync(resolve(__dirname, '../src/screens/RegistroScreen.tsx'), 'utf8');
    expect(styles).toMatch(
      /\.sol-overlay-surface\s*\{[^}]*border: 1px solid var\(--surface-border\)/,
    );
    expect(styles).toContain('--surface-border: transparent;');
    expect(styles).toContain('--surface-border: var(--line);');
    expect(overlays.match(/sol-overlay-surface/g)).toHaveLength(3);
    expect(overlays).toContain("background: 'var(--scrim)'");
    expect(overlays).toContain("boxShadow: 'var(--sheet-shadow)'");
    expect(overlays).toContain("boxShadow: 'var(--dialog-shadow)'");
    expect(registro).toContain("background: 'var(--scrim)'");
    expect(registro).toContain('className="sol-overlay-surface"');
    expect(registro).toContain("boxShadow: 'var(--dialog-shadow)'");
    for (const screen of ['Finanzas', 'Resumen']) {
      const content = readFileSync(
        resolve(__dirname, `../src/screens/${screen}Screen.tsx`),
        'utf8',
      );
      expect(content).toMatch(
        /className="sol-overlay-surface"\s+role="listbox"[\s\S]*?boxShadow: 'var\(--dialog-shadow\)'/,
      );
    }
  });
});

describe('V11-2 lote 2: ícones e realces', () => {
  const light = tokens(':root');
  const dark = { ...light, ...tokens("[data-theme='dark']") };

  it.each([
    ['claro', light],
    ['escuro', dark],
  ])('mantém ícones e texto legíveis no tema %s', (_name, theme) => {
    expect(contrast(theme['ink']!, theme['soft']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme['on-bad']!, theme['bad']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme['on-sol']!, theme['sol']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('usa as cores do tema nos ícones de instalação e alerta e nos realces laranja', () => {
    const readSource = (path: string) => readFileSync(resolve(__dirname, '../src', path), 'utf8');
    const iphone = readSource('components/InstalarIphoneSheet.tsx');
    const registro = readSource('screens/RegistroScreen.tsx');
    const cuenta = readSource('screens/CuentaScreens.tsx');
    const datos = readSource('screens/DatosScreens.tsx');

    expect(iphone).toContain("...iconBox, color: 'var(--ink)'");
    expect(registro).toMatch(
      /background: tone === 'bad' \? 'var\(--bad\)'[^\n]*\s+color: tone === 'bad' \? 'var\(--on-bad\)'/,
    );
    expect(styles).toMatch(
      /\.sol-billing-alert--overdue\s*\{[^}]*--billing-icon-bg: var\(--bad\);[^}]*--billing-icon-ink: var\(--on-bad\)/,
    );
    expect(registro).toMatch(/opt\.id === 'feriado'\s*\? 'var\(--on-sol\)'/);
    for (const screen of [cuenta, datos]) {
      expect(screen).toMatch(/background: 'var\(--sol\)',\s+color: 'var\(--on-sol\)'/);
    }
    expect(cuenta).toContain('<SolIcon name="check" size={18} sw={2.8} />');
  });
});

describe('V11-6 billing alerts contrast', () => {
  const light = tokens(':root');
  const dark = { ...light, ...tokens("[data-theme='dark']") };

  it.each([
    ['light', light],
    ['dark', dark],
  ])('keeps both billing alerts and actions readable in %s mode', (_name, theme) => {
    expect(contrast(theme['amb-ink']!, theme['amb-bg']!)).toBeGreaterThanOrEqual(7);
    expect(contrast(theme['bad-dark']!, theme['bad-bg']!)).toBeGreaterThanOrEqual(7);
    expect(contrast(theme['on-tone']!, theme['amb-ink']!)).toBeGreaterThanOrEqual(7);
    expect(contrast(theme['on-tone']!, theme['bad-dark']!)).toBeGreaterThanOrEqual(7);
    expect(contrast(theme['on-sol']!, theme['amb-icon']!)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme['on-bad']!, theme['bad']!)).toBeGreaterThanOrEqual(3);
  });
});
