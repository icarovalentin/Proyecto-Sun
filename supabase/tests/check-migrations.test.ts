import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  describeDivergence,
  diffMigrations,
  listMigrationFiles,
  main,
  readState,
} from './check-migrations';

const cleanup: string[] = [];

afterEach(() => {
  for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sun-migrations-'));
  mkdirSync(join(dir, 'supabase', 'migrations'), { recursive: true });
  cleanup.push(dir);
  return join(dir, 'supabase', 'migrations');
}

function make(dir: string, files: string[], applied: string[]) {
  for (const file of files) writeFileSync(join(dir, `${file}.sql`), '-- schema\n');
  writeFileSync(
    join(dir, 'state.json'),
    JSON.stringify({ applied, updatedAt: '2026-12-08T00:00:00.000Z' }, null, 2),
  );
}

function readApplied(dir: string): string[] {
  return (JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')) as { applied: string[] })
    .applied;
}

function readUpdatedAt(dir: string): string {
  return (JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')) as { updatedAt: string })
    .updatedAt;
}

function options(dir: string) {
  return {
    dir,
    stateFile: join(dir, 'state.json'),
    now: () => '2026-12-08T12:00:00.000Z',
    log: () => undefined,
    error: () => undefined,
  };
}

describe('migration gate checker', () => {
  it('passes when the directory matches the applied state', () => {
    const dir = tempDir();
    const files = ['20261202000000_init', '20261202010000_grants'];
    make(dir, files, files);
    expect(diffMigrations(listMigrationFiles(dir), readState(join(dir, 'state.json')))).toEqual([]);
  });

  it('fails when a migration is in the directory but not applied (the PR case)', () => {
    const dir = tempDir();
    make(dir, ['20261202000000_init', '20261208000000_new_table'], ['20261202000000_init']);
    const divs = diffMigrations(listMigrationFiles(dir), readState(join(dir, 'state.json')));
    expect(divs).toEqual([{ kind: 'not_applied', name: '20261208000000_new_table' }]);
    const msg = describeDivergence(divs[0]!);
    expect(msg).toContain('NÃO foi aplicada');
    expect(msg).toContain('--apply=');
    expect(msg).toContain('SQL Editor');
  });

  it('fails when the state points to a missing migration file', () => {
    const dir = tempDir();
    make(dir, ['20261202000000_init'], ['20261202000000_init', '20261208000000_removed']);
    const divs = diffMigrations(listMigrationFiles(dir), readState(join(dir, 'state.json')));
    expect(divs).toEqual([{ kind: 'missing_file', name: '20261208000000_removed' }]);
    expect(describeDivergence(divs[0]!)).toContain('não existe no diretório');
  });

  it('ignores rollback files in the directory listing', () => {
    const dir = tempDir();
    make(dir, ['20261202000000_init', '20261202000000_init.rollback'], ['20261202000000_init']);
    expect(listMigrationFiles(dir)).toEqual(['20261202000000_init']);
  });

  it('rejects a state.json without an applied array', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'state.json'), JSON.stringify({ updatedAt: 'x' }));
    expect(() => readState(join(dir, 'state.json'))).toThrow('"applied" deve ser uma lista');
  });

  describe('CLI flows', () => {
    it('--apply registers a new migration and bumps updatedAt', () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init', '20261208000000_new'], ['20261202000000_init']);
      expect(main(['--apply=20261208000000_new.sql'], options(dir))).toBe(0);
      expect(readApplied(dir)).toEqual(['20261202000000_init', '20261208000000_new']);
      expect(readUpdatedAt(dir)).toBe('2026-12-08T12:00:00.000Z');
      expect(main([], options(dir))).toBe(0);
    });

    it('--apply is idempotent when the migration is already registered', () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      expect(main(['--apply=20261202000000_init.sql'], options(dir))).toBe(0);
      expect(readApplied(dir)).toEqual(['20261202000000_init']);
    });

    it('--apply rejects a migration file that does not exist', () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      expect(main(['--apply=20990101000000_ghost.sql'], options(dir))).toBe(1);
      expect(readApplied(dir)).toEqual(['20261202000000_init']);
    });

    it('--fix removes a missing_file divergence', () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init', '20261208000000_removed']);
      expect(main(['--fix'], options(dir))).toBe(0);
      expect(readApplied(dir)).toEqual(['20261202000000_init']);
      expect(main([], options(dir))).toBe(0);
    });

    it('--fix is blocked while a not_applied migration exists', () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init', '20261208000000_new'], ['20261202000000_init']);
      const errors: string[] = [];
      const result = main(['--fix'], {
        ...options(dir),
        error: (m) => errors.push(m),
      });
      expect(result).toBe(1);
      expect(errors.join('\n')).toContain('--fix não é permitido');
      expect(readApplied(dir)).toEqual(['20261202000000_init']);
    });
  });
});
