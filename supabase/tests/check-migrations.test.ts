import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  describeDivergence,
  diffMigrations,
  listMigrationFiles,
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
});
