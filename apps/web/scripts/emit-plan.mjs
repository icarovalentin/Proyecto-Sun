import { copyFileSync, cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = resolve(webRoot, '..', '..', 'docs');
const distDir = resolve(webRoot, 'dist');

mkdirSync(distDir, { recursive: true });
copyFileSync(resolve(docsDir, 'plano.html'), resolve(distDir, 'plano.html'));
copyFileSync(resolve(docsDir, 'plan.json'), resolve(distDir, 'plan.json'));

// Static screen references (Solsticio), published at /desenhos for the owner to review.
const visualDir = resolve(docsDir, 'visual-reference');
cpSync(resolve(visualDir, 'html'), resolve(distDir, 'desenhos', 'html'), { recursive: true });
cpSync(resolve(visualDir, 'png'), resolve(distDir, 'desenhos', 'png'), { recursive: true });
