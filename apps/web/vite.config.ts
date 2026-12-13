import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const packageInfo = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };
let commit = '';
try {
  const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trimEnd();
  let clean = !dirty;
  if (process.env.VERCEL && dirty === ' M vercel.json') {
    const original = execFileSync('git', ['show', 'HEAD:vercel.json'], { encoding: 'utf8' });
    const current = readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8');
    clean = isDeepStrictEqual(JSON.parse(original), JSON.parse(current));
  }
  if (clean) {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const provider = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '';
    commit = !provider || provider === head ? head : '';
  }
} catch {
  // Without Git we cannot verify that the built files match the provider's commit.
  commit = '';
}

function offlineShell(): Plugin {
  return {
    name: 'sun-offline-shell',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle)
        .filter(
          (name) => name === 'index.html' || (/^assets\//.test(name) && !name.endsWith('.map')),
        )
        .map((name) => `/${name}`)
        .sort();
      const publicAssets = [
        '/manifest.webmanifest',
        '/icon.svg',
        '/icon-192.png',
        '/icon-512.png',
        '/icon-maskable-512.png',
        '/apple-touch-icon.png',
      ];
      const shell = [...new Set(['/index.html', ...publicAssets, ...assets])];
      const worker = readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8');
      const version = createHash('sha256')
        .update(worker)
        .update(readFileSync(new URL('./index.html', import.meta.url)));
      for (const name of publicAssets) {
        version.update(name).update(readFileSync(new URL(`./public${name}`, import.meta.url)));
      }
      for (const [name, file] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
        if (!assets.includes(`/${name}`)) continue;
        version.update(name).update(file.type === 'chunk' ? file.code : file.source);
      }
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: worker
          .replace('__SUN_CACHE_VERSION__', version.digest('hex').slice(0, 16))
          .replace('/*__SUN_SHELL__*/ []', JSON.stringify(shell)),
      });
    },
  };
}

function androidSentryRelease(): Plugin {
  let dsn = '';
  return {
    name: 'sun-android-sentry-release',
    apply: 'build',
    configResolved(config) {
      if (process.env.SUN_ANDROID_RELEASE !== '1') return;
      dsn = (config.env.VITE_SENTRY_DSN ?? '').trim();
      try {
        const parsed = new URL(dsn);
        if (
          !['http:', 'https:'].includes(parsed.protocol) ||
          !parsed.username ||
          parsed.password ||
          !parsed.hostname ||
          !/^\/\d+\/?$/.test(parsed.pathname) ||
          parsed.search ||
          parsed.hash
        ) {
          throw new Error();
        }
      } catch {
        throw new Error('Android release exige DSN Sentry válido e não vazio.');
      }
      if (!commit) throw new Error('Android release exige commit Git limpo e verificável.');
    },
    writeBundle(options, bundle) {
      if (process.env.SUN_ANDROID_RELEASE !== '1') return;
      const matches = Object.values(bundle).filter(
        (file) => file.type === 'chunk' && file.code.includes(dsn),
      );
      const match = matches[0];
      if (matches.length !== 1 || !match || match.type !== 'chunk') {
        throw new Error('Não foi possível confirmar Sentry no bundle Android.');
      }
      if (!options.dir) throw new Error('Diretório dos assets Android indisponível.');
      writeFileSync(
        join(options.dir, 'sun-sentry-build.json'),
        JSON.stringify({
          version: 1,
          commit,
          chunk: match.fileName,
          sha256: createHash('sha256')
            .update(readFileSync(join(options.dir, match.fileName)))
            .digest('hex'),
        }),
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), offlineShell(), androidSentryRelease()],
  define: {
    __SUN_VERSION__: JSON.stringify(packageInfo.version),
    __SUN_COMMIT__: JSON.stringify(commit),
    __SUN_BUILD__: JSON.stringify(process.env.SUN_BUILD_NUMBER || ''),
  },
  build: { target: 'es2022', sourcemap: true },
});
