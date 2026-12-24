import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  removeWebOnlyAssets,
  sealAssets,
  verifyAssets,
} from '../scripts/android-release-assets.mjs';

const roots: string[] = [];
const commit = 'a'.repeat(40);
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'sun-release-'));
  roots.push(root);
  const dist = join(root, 'dist');
  const copied = join(root, 'public');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  const js = 'synthetic compiled code';
  writeFileSync(join(dist, 'assets', 'app.js'), js);
  writeFileSync(join(dist, 'index.html'), '<html></html>');
  writeFileSync(
    join(dist, 'sun-sentry-build.json'),
    JSON.stringify({
      version: 1,
      commit,
      chunk: 'assets/app.js',
      sha256: createHash('sha256').update(js).digest('hex'),
    }),
  );
  cpSync(dist, copied, { recursive: true });
  const plugins = join(root, 'capacitor.plugins.json');
  writeFileSync(plugins, '[]');
  return { dist, copied, plugins };
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('assets Android de release', () => {
  const plugin = { pkg: 'test', classpath: 'com.example.TestPlugin' };
  it.each(['{', '{}', '[null]', '[{}]', JSON.stringify([plugin, plugin])])(
    'rejeita manifesto inválido %s',
    (value) => {
      const { dist, copied, plugins } = fixture();
      writeFileSync(plugins, value);
      expect(() => sealAssets(dist, copied, commit)).toThrow();
    },
  );
  it('exige o manifesto antes e depois de selar', () => {
    const { dist, copied, plugins } = fixture();
    sealAssets(dist, copied, commit);
    rmSync(plugins);
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
    expect(() => sealAssets(dist, copied, commit)).toThrow();
  });
  it('detecta inclusão e remoção após preparação e aceita nova lista selada', () => {
    const { dist, copied, plugins } = fixture();
    sealAssets(dist, copied, commit);
    writeFileSync(plugins, JSON.stringify([plugin]));
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
    sealAssets(dist, copied, commit);
    writeFileSync(plugins, '[]');
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
  });
  it('aceita cópia íntegra do build e commit correspondentes', () => {
    const { dist, copied } = fixture();
    sealAssets(dist, copied, commit);
    expect(() => verifyAssets(dist, copied, commit)).not.toThrow();
  });
  it('tira só os desenhos do build local antes da cópia', () => {
    const { dist, copied } = fixture();
    mkdirSync(join(dist, 'desenhos', 'png'), { recursive: true });
    writeFileSync(join(dist, 'desenhos', 'png', 'tela.png'), 'png');
    writeFileSync(join(dist, 'plano.html'), 'painel');
    removeWebOnlyAssets(dist);
    expect(existsSync(join(dist, 'desenhos'))).toBe(false);
    expect(existsSync(join(dist, 'plano.html'))).toBe(true);
    expect(existsSync(join(dist, 'assets', 'app.js'))).toBe(true);
    expect(() => removeWebOnlyAssets(dist)).not.toThrow();
    cpSync(dist, copied, { recursive: true });
    expect(() => sealAssets(dist, copied, commit)).not.toThrow();
  });
  it.each(['dist', 'copied'] as const)('rejeita release com desenhos em %s', (place) => {
    const paths = fixture();
    sealAssets(paths.dist, paths.copied, commit);
    mkdirSync(join(paths[place], 'desenhos'));
    expect(() => verifyAssets(paths.dist, paths.copied, commit)).toThrow('desenhos');
    expect(() => sealAssets(paths.dist, paths.copied, commit)).toThrow('desenhos');
  });
  it('rejeita ausência de evidência e commit diferente', () => {
    const { dist, copied } = fixture();
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
    sealAssets(dist, copied, commit);
    expect(() => verifyAssets(dist, copied, 'b'.repeat(40))).toThrow();
  });
  it('rejeita bundle alterado após a cópia', () => {
    const { dist, copied } = fixture();
    sealAssets(dist, copied, commit);
    writeFileSync(join(copied, 'assets/app.js'), 'stale');
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
  });
  it('rejeita build web novo com cópia antiga e evidência falsificada', () => {
    const { dist, copied } = fixture();
    sealAssets(dist, copied, commit);
    writeFileSync(join(dist, 'index.html'), 'novo');
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
    writeFileSync(join(copied, 'sun-sentry-build.json'), '{}');
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
  });
  it('rejeita remoção ou inclusão de arquivos após selar', () => {
    const { dist, copied } = fixture();
    sealAssets(dist, copied, commit);
    rmSync(join(copied, 'index.html'));
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
    cpSync(join(dist, 'index.html'), join(copied, 'index.html'));
    writeFileSync(join(copied, 'unexpected.js'), 'novo');
    expect(() => verifyAssets(dist, copied, commit)).toThrow();
  });
});
