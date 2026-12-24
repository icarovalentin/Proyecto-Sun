import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { cleanCommit, removeWebOnlyAssets, sealAssets } from './android-release-assets.mjs';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
function run(script, args = [], env = process.env) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: web,
    env,
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('Falha ao preparar assets Android.');
}
try {
  const commit = cleanCommit();
  run(require.resolve('typescript/bin/tsc'), ['-p', 'tsconfig.json']);
  run(join(web, 'node_modules/vite/bin/vite.js'), ['build'], {
    ...process.env,
    SUN_ANDROID_RELEASE: '1',
  });
  run(join(web, 'scripts/emit-plan.mjs'));
  removeWebOnlyAssets(join(web, 'dist'));
  const cap = join(web, 'node_modules/@capacitor/cli/bin/capacitor');
  run(cap, ['copy', 'android']);
  // Never inherit a manifest from a previous preparation.
  rmSync(join(web, 'android/app/src/main/assets/capacitor.plugins.json'), { force: true });
  run(cap, ['update', 'android']);
  if (cleanCommit() !== commit) throw new Error('Configuração nativa mudou durante a preparação.');
  sealAssets(join(web, 'dist'), join(web, 'android/app/src/main/assets/public'), commit);
  process.stdout.write('Assets Android preparados e verificados.\n');
} catch {
  process.stderr.write('Preparação dos assets Android falhou.\n');
  process.exitCode = 1;
}
