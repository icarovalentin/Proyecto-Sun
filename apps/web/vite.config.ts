import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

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
  build: { target: 'es2022', sourcemap: true },
});
