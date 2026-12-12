import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const packageInfo = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };
let commit = '';
try {
  const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trimEnd();
  if (process.env.VERCEL) console.info(`Build identity diagnostic: git status ${dirty ? 'dirty' : 'clean'}`);
  if (process.env.VERCEL && dirty) {
    console.info('Build identity diagnostic: entries', dirty.split('\n').map((entry) => ({
      status: entry.slice(0, 2),
      pathHash: createHash('sha256').update(entry.slice(3).trim()).digest('hex'),
    })));
    const original = JSON.parse(execFileSync('git', ['show', 'HEAD:vercel.json'], { encoding: 'utf8' }));
    const current = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
    const known = ['$schema', 'framework', 'installCommand', 'buildCommand', 'outputDirectory', 'headers', 'rewrites'];
    console.info('Build identity diagnostic: changed config keys', known.filter((key) => JSON.stringify(original[key]) !== JSON.stringify(current[key])));
    console.info('Build identity diagnostic: unknown config keys', Object.keys(current).filter((key) => !known.includes(key)).length);
  }
  if (!dirty) {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const provider = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '';
    if (process.env.VERCEL) console.info(`Build identity diagnostic: provider ${provider ? (provider === head ? 'matches' : 'differs') : 'absent'}`);
    commit = !provider || provider === head ? head : '';
  }
} catch {
  if (process.env.VERCEL) console.info('Build identity diagnostic: Git unavailable');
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

export default defineConfig({
  plugins: [react(), offlineShell()],
  define: {
    __SUN_VERSION__: JSON.stringify(packageInfo.version),
    __SUN_COMMIT__: JSON.stringify(commit),
    __SUN_BUILD__: JSON.stringify(process.env.SUN_BUILD_NUMBER || ''),
  },
  build: { target: 'es2022', sourcemap: true },
});
