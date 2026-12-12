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
 *   node supabase/tests/check-migrations.ts --live  # diagnóstico read-only, não gate de release
 *   node supabase/tests/check-migrations.ts --supabase-ref=<ref>  # modo live com outro projeto
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const STATE_FILE = join(MIGRATIONS_DIR, 'state.json');
const LIVE_MAP_FILE = join(MIGRATIONS_DIR, 'live-map.json');

export interface MigrationState {
  applied: string[];
  updatedAt: string;
}

export interface RunOptions {
  dir?: string;
  stateFile?: string;
  liveMapFile?: string;
  now?: () => string;
  log?: (message: string) => void;
  error?: (message: string) => void;
  env?: { SUPABASE_ACCESS_TOKEN?: string };
  fetch?: typeof fetch;
}

export const DEFAULT_SUPABASE_REF = 'jmwykvyumdgeebaefmkx';

interface LiveMigration {
  version: string;
  name: string;
}

function isLiveMigration(value: unknown): value is LiveMigration {
  if (!value || typeof value !== 'object') return false;
  const migration = value as Record<string, unknown>;
  return (
    typeof migration.version === 'string' &&
    migration.version.length > 0 &&
    typeof migration.name === 'string' &&
    migration.name.length > 0
  );
}

/** Consulta somente leitura; qualquer falha impede o gate em vez de usar state.json. */
export async function readLiveState(
  projectRef: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MigrationState> {
  let response: Response;
  try {
    response = await fetchImpl(
      `https://api.supabase.com/v1/projects/${projectRef}/database/migrations`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `Não foi possível consultar a Management API do Supabase: ${detail}. state.json não será usado como fallback.`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `Management API do Supabase respondeu HTTP ${response.status}. state.json não será usado como fallback.`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Management API retornou uma resposta inválida (JSON esperado).');
  }
  if (!Array.isArray(payload) || !payload.every(isLiveMigration)) {
    throw new Error(
      'Management API retornou uma resposta inválida: esperada lista de { version, name }.',
    );
  }

  const applied = payload.map((migration) => `${migration.version}_${migration.name}`);
  return { applied: [...new Set(applied)].sort(), updatedAt: '' };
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

export interface LiveMap {
  matches: Record<string, string>;
  allowMissingLive: string[];
}

function migrationSuffix(name: string): string | null {
  return /^[0-9]+_(.+)$/.exec(name)?.[1] ?? null;
}

/** Contrato explícito para timestamps diferentes; nunca infere equivalência pelo sufixo sozinho. */
export function readLiveMap(file: string = LIVE_MAP_FILE): LiveMap {
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('live-map.json inválido: esperado um objeto.');
  }
  const raw = parsed as Record<string, unknown>;
  if (!raw.matches || typeof raw.matches !== 'object' || Array.isArray(raw.matches)) {
    throw new Error('live-map.json inválido: "matches" deve ser um objeto.');
  }
  if (
    !Array.isArray(raw.allowMissingLive) ||
    !raw.allowMissingLive.every((n) => typeof n === 'string')
  ) {
    throw new Error('live-map.json inválido: "allowMissingLive" deve ser uma lista de nomes.');
  }

  const matches: Record<string, string> = {};
  const liveNames = new Set<string>();
  for (const [fileName, liveName] of Object.entries(raw.matches)) {
    if (typeof liveName !== 'string') {
      throw new Error(`live-map.json inválido: destino de "${fileName}" deve ser texto.`);
    }
    const fileSuffix = migrationSuffix(fileName);
    if (!fileSuffix || migrationSuffix(liveName) !== fileSuffix) {
      throw new Error(
        `live-map.json inválido: "${fileName}" e "${liveName}" precisam ter o mesmo sufixo.`,
      );
    }
    if (liveNames.has(liveName)) {
      throw new Error(
        `live-map.json inválido: registro ao vivo "${liveName}" mapeado mais de uma vez.`,
      );
    }
    liveNames.add(liveName);
    matches[fileName] = liveName;
  }

  const allowMissingLive = raw.allowMissingLive as string[];
  if (new Set(allowMissingLive).size !== allowMissingLive.length) {
    throw new Error('live-map.json inválido: "allowMissingLive" contém nomes duplicados.');
  }
  for (const name of allowMissingLive) {
    if (!migrationSuffix(name)) {
      throw new Error(`live-map.json inválido: nome de baseline inválido "${name}".`);
    }
    if (matches[name]) {
      throw new Error(
        `live-map.json inválido: "${name}" não pode estar em matches e allowMissingLive.`,
      );
    }
  }
  return { matches, allowMissingLive };
}

export interface Divergence {
  kind: 'not_applied' | 'missing_file' | 'duplicate_live_match';
  name: string;
  liveName?: string;
  otherName?: string;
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

/**
 * Diagnóstico live: nomes completos idênticos casam diretamente. Timestamps diferentes
 * só casam pelo sufixo quando o par completo está declarado em live-map.json.
 * Baselines sem par remoto precisam estar nominalmente em allowMissingLive.
 */
export function diffLiveMigrations(
  files: string[],
  state: MigrationState,
  liveMap: LiveMap,
): Divergence[] {
  const divergences: Divergence[] = [];
  const liveNames = new Set(state.applied);
  const allowedMissing = new Set(liveMap.allowMissingLive);
  const consumedLive = new Map<string, string>();

  const consumeLive = (name: string, liveName: string) => {
    const otherName = consumedLive.get(liveName);
    if (otherName) {
      divergences.push({ kind: 'duplicate_live_match', name, otherName, liveName });
      return;
    }
    consumedLive.set(liveName, name);
  };

  for (const name of files) {
    const mappedLiveName = liveMap.matches[name];
    if (mappedLiveName) {
      if (liveNames.has(mappedLiveName)) {
        consumeLive(name, mappedLiveName);
      } else {
        divergences.push({ kind: 'not_applied', name, liveName: mappedLiveName });
      }
      continue;
    }
    if (liveNames.has(name)) {
      consumeLive(name, name);
      continue;
    }
    if (!allowedMissing.has(name)) divergences.push({ kind: 'not_applied', name });
  }

  for (const name of state.applied) {
    if (!consumedLive.has(name)) divergences.push({ kind: 'missing_file', name });
  }
  return divergences;
}

export function describeDivergence(div: Divergence, source: 'state' | 'live' = 'state'): string {
  if (div.kind === 'duplicate_live_match') {
    return [
      `❌ Diagnóstico live: o registro "${div.liveName}" foi casado com dois arquivos: "${div.otherName}" e "${div.name}".`,
      `   A reconciliação precisa ser um-para-um, inclusive entre match exato e par explícito.`,
      `   Revise supabase/migrations/live-map.json e os arquivos locais; nenhum estado foi alterado.`,
    ].join('\n');
  }

  if (div.kind === 'not_applied') {
    const steps =
      source === 'live'
        ? [
            `   1. Confirme se ${div.liveName ?? div.name} existe na Management API.`,
            `   2. Se só o timestamp divergir, revise o par explícito em supabase/migrations/live-map.json.`,
            `   3. Se for um baseline intencionalmente sem par, exija revisão e registre o nome completo em allowMissingLive.`,
            `   4. Não renomeie migrations nem trate este diagnóstico como o gate offline de release.`,
          ]
        : [
            `   2. Depois de confirmar, rode: node supabase/tests/check-migrations.ts --apply=${div.name}.sql`,
            `   3. Commit o state.json atualizado junto com o código.`,
          ];
    return [
      source === 'live'
        ? `❌ Diagnóstico live: migration "${div.name}" não foi confirmada na Management API.`
        : `❌ Migration "${div.name}" NÃO foi aplicada em produção.`,
      ...(div.liveName
        ? [`   O live-map.json esperava o registro ao vivo "${div.liveName}".`]
        : []),
      source === 'live'
        ? `   O arquivo, o contrato e os registros ao vivo divergem; isso não prova ausência de schema.`
        : `   O código desta branch referencia schema que ainda não existe no banco do projeto Sun.`,
      `   O que fazer:`,
      ...(source === 'live'
        ? []
        : [`   1. Aplique ${div.name}.sql no SQL Editor do Supabase (ou supabase db push).`]),
      ...steps,
    ].join('\n');
  }

  const sourceLabel = source === 'live' ? 'A Management API do Supabase' : 'state.json';
  const recovery =
    source === 'live'
      ? [
          `   - Restaure o arquivo se ele foi apagado por engano.`,
          `   - --fix não altera o banco e não resolve esta divergência ao vivo.`,
        ]
      : [
          `   - Se a migration foi realmente removida do schema, rode: node supabase/tests/check-migrations.ts --fix`,
          `   - Se o arquivo foi apagado por engano, restaure-o antes de aplicar.`,
        ];
  return [
    `❌ ${sourceLabel} aponta a migration "${div.name}" mas o arquivo ${div.name}.sql não existe no diretório.`,
    `   Isso significa rollback/remoção acidental ou estado desatualizado.`,
    `   O que fazer:`,
    ...recovery,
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

export async function main(
  argv: string[] = process.argv.slice(2),
  opts: RunOptions = {},
): Promise<number> {
  const dir = opts.dir ?? MIGRATIONS_DIR;
  const stateFile = opts.stateFile ?? STATE_FILE;
  const liveMapFile = opts.liveMapFile ?? LIVE_MAP_FILE;
  const now = opts.now ?? (() => new Date().toISOString());
  const log = opts.log ?? ((m: string) => console.log(m));
  const error = opts.error ?? ((m: string) => console.error(m));

  const fix = argv.includes('--fix');
  const applyArg = argv.find((a) => a.startsWith('--apply='));
  const refArg = argv.find((a) => a.startsWith('--supabase-ref='));
  const live = argv.includes('--live') || refArg !== undefined;
  const files = listMigrationFiles(dir);

  if (live) {
    log(
      'ℹ️ --live é um diagnóstico somente leitura e NÃO é o gate de release; o gate bloqueante é o modo offline (state.json).',
    );
  }

  if (live && (fix || applyArg)) {
    error('❌ --live/--supabase-ref é somente leitura e não aceita --fix nem --apply.');
    return 1;
  }

  let state: MigrationState;
  let liveMap: LiveMap | undefined;
  let source: 'state' | 'live' = 'state';
  if (live) {
    source = 'live';
    const projectRef = refArg?.slice('--supabase-ref='.length) ?? DEFAULT_SUPABASE_REF;
    if (!/^[a-z0-9]{20}$/.test(projectRef)) {
      error(
        '❌ ref do projeto inválido: use os 20 caracteres alfanuméricos minúsculos do Supabase.',
      );
      return 1;
    }
    const accessToken = opts.env
      ? opts.env.SUPABASE_ACCESS_TOKEN
      : process.env.SUPABASE_ACCESS_TOKEN;
    if (!accessToken?.trim()) {
      error(
        '❌ --live exige SUPABASE_ACCESS_TOKEN no ambiente. state.json não será usado como fallback.',
      );
      return 1;
    }
    try {
      liveMap = readLiveMap(liveMapFile);
      state = await readLiveState(projectRef, accessToken, opts.fetch);
    } catch (cause) {
      error(`❌ ${cause instanceof Error ? cause.message : String(cause)}`);
      return 1;
    }
  } else {
    state = readState(stateFile);
  }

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

  const divergences = live
    ? diffLiveMigrations(files, state, liveMap!)
    : diffMigrations(files, state);
  if (divergences.length === 0) {
    if (live) {
      log(
        `✅ Diagnóstico live em dia: ${files.length} arquivos reconciliados pela Management API, live-map.json e allow-list explícita.`,
      );
    } else {
      log(
        `✅ Migrations em dia: ${files.length} aplicadas correspondem ao diretório (state.json).`,
      );
    }
    return 0;
  }

  const hasNotApplied = divergences.some((d) => d.kind === 'not_applied');
  if (fix && !hasNotApplied) {
    writeState(files, state, stateFile, now);
    log(`✅ state.json sincronizado com o diretório (arquivos removidos ignorados).`);
    return 0;
  }

  for (const div of divergences) {
    error(describeDivergence(div, source));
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
  process.exitCode = await main();
}
