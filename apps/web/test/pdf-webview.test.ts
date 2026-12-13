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
});
