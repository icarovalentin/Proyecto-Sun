import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('PDF em WebView antiga', () => {
  it('gera PDF com acentos, moeda e glifo ausente sem Array.prototype.at', () => {
    const fixture = fileURLToPath(new URL('./pdf-webview-fixture.mjs', import.meta.url));
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const output = execFileSync(process.execPath, [fixture, root], { encoding: 'utf8' });
    expect(output).toContain('PDF válido:');
  });

  it('gera campos de formulário sem Array.prototype.at', () => {
    const fixture = fileURLToPath(new URL('./pdf-webview-fixture.mjs', import.meta.url));
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const output = execFileSync(process.execPath, [fixture, root, 'form'], { encoding: 'utf8' });
    expect(output).toContain('PDF válido:');
  });

  it('carrega o motor de PDF sem Object.hasOwn', () => {
    const fixture = fileURLToPath(new URL('./pdf-webview-fixture.mjs', import.meta.url));
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const output = execFileSync(process.execPath, [fixture, root, 'import'], { encoding: 'utf8' });
    expect(output).toContain('PDF válido:');
  });

  it.each(['at', 'hasOwn', 'replaceAll', 'all'])(
    'gera o informe real com fontes reais sem os métodos do cenário %s',
    (missing) => {
      const fixture = fileURLToPath(new URL('./pdf-real-fixture.mjs', import.meta.url));
      const root = fileURLToPath(new URL('../../../', import.meta.url));
      const output = execFileSync(process.execPath, [fixture, root, missing], {
        encoding: 'utf8',
      });
      const result = JSON.parse(output) as { ok: boolean; pages: number };
      expect(result.ok).toBe(true);
      expect(result.pages).toBe(2);
    },
    // Each scenario starts a fresh Node/Vite process and renders a two-page PDF.
    15_000,
  );
});
