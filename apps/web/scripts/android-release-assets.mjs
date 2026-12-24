import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import process from 'node:process';
import { TextDecoder } from 'node:util';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestName = 'sun-release-assets.json';
// Published at /desenhos on the website for review; the app never opens it.
const webOnlyDir = 'desenhos';
const hash = (data) => createHash('sha256').update(data).digest('hex');

function files(root, dir = '') {
  const result = {};
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const name = dir ? `${dir}/${entry.name}` : entry.name;
    if (name === manifestName) continue;
    if (entry.isDirectory()) Object.assign(result, files(root, name));
    else if (entry.isFile()) result[name] = hash(readFileSync(join(root, name)));
    else throw new Error('Asset não é arquivo regular.');
  }
  return result;
}

function pluginHash(copied) {
  const data = readFileSync(join(copied, '..', 'capacitor.plugins.json'));
  const plugins = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
  if (
    !Array.isArray(plugins) ||
    plugins.some(
      (entry) =>
        typeof entry?.pkg !== 'string' ||
        !entry.pkg.trim() ||
        typeof entry.classpath !== 'string' ||
        !/^[\w$]+(?:\.[\w$]+)+$/.test(entry.classpath),
    ) ||
    new Set(plugins.map((entry) => entry.classpath)).size !== plugins.length
  ) {
    throw new Error('capacitor.plugins.json inválido.');
  }
  return hash(data);
}

/** Drops website-only files from the local build before it is copied into the Android project. */
export function removeWebOnlyAssets(dist) {
  rmSync(join(dist, webOnlyDir), { recursive: true, force: true });
}

export function verifyAssets(dist, copied, commit) {
  if ([dist, copied].some((root) => existsSync(join(root, webOnlyDir)))) {
    throw new Error('Os desenhos do site não podem entrar no pacote Android.');
  }
  const source = files(dist);
  const actual = files(copied);
  const manifest = JSON.parse(readFileSync(join(copied, manifestName), 'utf8'));
  const proof = JSON.parse(readFileSync(join(copied, 'sun-sentry-build.json'), 'utf8'));
  if (
    !/^[0-9a-f]{40,64}$/.test(commit) ||
    manifest.version !== 2 ||
    manifest.pluginsSha256 !== pluginHash(copied) ||
    manifest.commit !== commit ||
    proof.version !== 1 ||
    proof.commit !== commit ||
    !/^assets\/[A-Za-z0-9_.-]+\.js$/.test(proof.chunk) ||
    actual[proof.chunk] !== proof.sha256 ||
    JSON.stringify(Object.entries(actual).sort()) !==
      JSON.stringify(Object.entries(manifest.files).sort()) ||
    Object.entries(source).some(([name, digest]) => actual[name] !== digest)
  ) {
    throw new Error('Assets Android de release ausentes, antigos ou divergentes.');
  }
}

export function sealAssets(dist, copied, commit) {
  const proof = JSON.parse(readFileSync(join(dist, 'sun-sentry-build.json'), 'utf8'));
  if (proof.commit !== commit) throw new Error('O build web não corresponde ao commit.');
  writeFileSync(
    join(copied, manifestName),
    JSON.stringify({ version: 2, commit, pluginsSha256: pluginHash(copied), files: files(copied) }),
  );
  verifyAssets(dist, copied, commit);
}

export function cleanCommit() {
  const options = { cwd: web, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
  if (execFileSync('git', ['status', '--porcelain'], options).trim()) {
    throw new Error('Android release exige checkout limpo.');
  }
  return execFileSync('git', ['rev-parse', 'HEAD'], options).trim();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv[2] !== 'verify') throw new Error('Operação inválida.');
    verifyAssets(join(web, 'dist'), join(web, 'android/app/src/main/assets/public'), cleanCommit());
    process.stdout.write('Assets Android de release verificados.\n');
  } catch {
    process.stderr.write('Falha na verificação de assets Android de release.\n');
    process.exitCode = 1;
  }
}
