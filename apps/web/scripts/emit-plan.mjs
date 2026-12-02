import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = resolve(webRoot, '..', '..', 'docs');
const distDir = resolve(webRoot, 'dist');

mkdirSync(distDir, { recursive: true });
copyFileSync(resolve(docsDir, 'plano.html'), resolve(distDir, 'plano.html'));
copyFileSync(resolve(docsDir, 'plan.json'), resolve(distDir, 'plan.json'));
