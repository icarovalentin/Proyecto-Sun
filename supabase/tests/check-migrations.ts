/**
 * Gate de migrations: impede que um PR referencie tabelas/colunas novas sem
 * a migration correspondente aplicada em produção.
 *
 * Como funciona:
 * - O diretório `supabase/migrations/*.sql` contém o schema que o código espera.
 * - `supabase/migrations/state.json` é o estado versionado das migrations JÁ
 *   aplicadas no projeto Sun (a fonte da verdade manual, atualizada só depois
 *   de aplicar a migration no SQL Editor).
 * - O checker falha o CI se houver uma migration no diretório sem estar no
 *   estado (schema novo ainda não aplicado) ou se o estado apontar uma
 *   migration inexistente (rollback/remoção acidental).
 *
 * Uso:
 *   node supabase/tests/check-migrations.ts            # verifica
 *   node supabase/tests/check-migrations.ts --fix      # atualiza state.json p/ o diretório
 *   node supabase/tests/check-migrations.ts --apply=<arquivo.sql>  # registra uma migration aplicada
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const STATE_FILE = join(MIGRATIONS_DIR, 'state.json');

export interface MigrationState {
  applied: string[];
  updatedAt: string;
}

export interface RunOptions {
  dir?: string;
  stateFile?: string;
  now?: () => string;
  log?: (message: string) => void;
  error?: (message: string) => void;
}

/** Migration files that actually apply schema (never the rollback pairs). */
export function listMigrationFiles(dir: string = MIGRATIONS_DIR): string[] {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => file.replace(/\.sql$/, ''))
    .filter((name) => !name.endsWith('.rollback'))
    .sort();
}

export function readState(file: string = STATE_FILE): MigrationState {
  const raw = readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw) as Partial<MigrationState>;
  if (!Array.isArray(parsed.applied)) {
    throw new Error(`state.json inválido: "applied" deve ser uma lista.`);
  }
  return { applied: [...new Set(parsed.applied)].sort(), updatedAt: parsed.updatedAt ?? '' };
}

export interface Divergence {
  kind: 'not_applied' | 'missing_file';
  name: string;
}

/**
 * Compare o diretório com o estado. Retorna as divergências em ordem estável.
 * - not_applied: migration existe no diretório mas não está em state.applied.
 * - missing_file: state.applied aponta migration sem arquivo .sql no diretório.
 */
export function diffMigrations(
  files: string[] = listMigrationFiles(),
  state: MigrationState = readState(),
): Divergence[] {
  const divergences: Divergence[] = [];
  for (const name of files) {
    if (!state.applied.includes(name)) divergences.push({ kind: 'not_applied', name });
  }
  for (const name of state.applied) {
    if (!files.includes(name)) divergences.push({ kind: 'missing_file', name });
  }
  return divergences;
}

export function describeDivergence(div: Divergence): string {
  if (div.kind === 'not_applied') {
    return [
      `❌ Migration "${div.name}" NÃO foi aplicada em produção.`,
      `   O código desta branch referencia schema que ainda não existe no banco do projeto Sun.`,
      `   O que fazer:`,
      `   1. Aplique ${div.name}.sql no SQL Editor do Supabase (ou supabase db push).`,
      `   2. Depois de confirmar, rode: node supabase/tests/check-migrations.ts --apply=${div.name}.sql`,
      `   3. Commit o state.json atualizado junto com o código.`,
    ].join('\n');
  }
  return [
    `❌ state.json aponta a migration "${div.name}" mas o arquivo ${div.name}.sql não existe no diretório.`,
    `   Isso significa rollback/remoção acidental ou estado desatualizado.`,
    `   O que fazer:`,
    `   - Se a migration foi realmente removida do schema, rode: node supabase/tests/check-migrations.ts --fix`,
    `   - Se o arquivo foi apagado por engano, restaure-o antes de aplicar.`,
  ].join('\n');
}

export function writeState(
  files: string[],
  state: MigrationState,
  file: string = STATE_FILE,
  now: () => string = () => new Date().toISOString(),
): void {
  writeFileSync(
    file,
    JSON.stringify({ applied: [...new Set(files)].sort(), updatedAt: now() }, null, 2) + '\n',
  );
}

export function main(argv: string[] = process.argv.slice(2), opts: RunOptions = {}): number {
  const dir = opts.dir ?? MIGRATIONS_DIR;
  const stateFile = opts.stateFile ?? STATE_FILE;
  const now = opts.now ?? (() => new Date().toISOString());
  const log = opts.log ?? ((m: string) => console.log(m));
  const error = opts.error ?? ((m: string) => console.error(m));

  const fix = argv.includes('--fix');
  const applyArg = argv.find((a) => a.startsWith('--apply='));
  const files = listMigrationFiles(dir);
  const state = readState(stateFile);

  if (applyArg) {
    const name = applyArg.slice('--apply='.length).replace(/\.sql$/, '');
    if (!files.includes(name)) {
      error(`❌ Arquivo ${name}.sql não existe em supabase/migrations.`);
      return 1;
    }
    if (state.applied.includes(name)) {
      log(`✅ Já registrada como aplicada: ${name}.`);
      return 0;
    }
    writeState([...state.applied, name], state, stateFile, now);
    log(`✅ Registrada como aplicada: ${name} (state.json atualizado).`);
    return 0;
  }

  const divergences = diffMigrations(files, state);
  if (divergences.length === 0) {
    log(`✅ Migrations em dia: ${files.length} aplicadas correspondem ao diretório.`);
    return 0;
  }

  const hasNotApplied = divergences.some((d) => d.kind === 'not_applied');
  if (fix && !hasNotApplied) {
    writeState(files, state, stateFile, now);
    log(`✅ state.json sincronizado com o diretório (arquivos removidos ignorados).`);
    return 0;
  }

  for (const div of divergences) {
    error(describeDivergence(div));
    error('');
  }

  if (fix && hasNotApplied) {
    error(
      `❌ --fix não é permitido com migration não aplicada. Aplique ${divergences
        .filter((d) => d.kind === 'not_applied')
        .map((d) => d.name)
        .join(', ')} no banco e registre com --apply.`,
    );
  }
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
