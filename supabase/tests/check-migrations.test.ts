import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  describeDivergence,
  diffMigrations,
  listMigrationFiles,
  main,
  readLiveMap,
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

function writeLiveMap(
  dir: string,
  matches: Record<string, string> = {},
  allowMissingLive: string[] = [],
) {
  writeFileSync(join(dir, 'live-map.json'), JSON.stringify({ matches, allowMissingLive }, null, 2));
}

function make(dir: string, files: string[], applied: string[]) {
  for (const file of files) writeFileSync(join(dir, `${file}.sql`), '-- schema\n');
  writeFileSync(
    join(dir, 'state.json'),
    JSON.stringify({ applied, updatedAt: '2026-12-08T00:00:00.000Z' }, null, 2),
  );
  writeLiveMap(dir);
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
    liveMapFile: join(dir, 'live-map.json'),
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
    it('--apply registers a new migration and bumps updatedAt', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init', '20261208000000_new'], ['20261202000000_init']);
      expect(await main(['--apply=20261208000000_new.sql'], options(dir))).toBe(0);
      expect(readApplied(dir)).toEqual(['20261202000000_init', '20261208000000_new']);
      expect(readUpdatedAt(dir)).toBe('2026-12-08T12:00:00.000Z');
      expect(await main([], options(dir))).toBe(0);
    });

    it('--apply is idempotent when the migration is already registered', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      expect(await main(['--apply=20261202000000_init.sql'], options(dir))).toBe(0);
      expect(readApplied(dir)).toEqual(['20261202000000_init']);
    });

    it('--apply rejects a migration file that does not exist', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      expect(await main(['--apply=20990101000000_ghost.sql'], options(dir))).toBe(1);
      expect(readApplied(dir)).toEqual(['20261202000000_init']);
    });

    it('--fix removes a missing_file divergence', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init', '20261208000000_removed']);
      expect(await main(['--fix'], options(dir))).toBe(0);
      expect(readApplied(dir)).toEqual(['20261202000000_init']);
      expect(await main([], options(dir))).toBe(0);
    });

    it('--fix is blocked while a not_applied migration exists', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init', '20261208000000_new'], ['20261202000000_init']);
      const errors: string[] = [];
      const result = await main(['--fix'], {
        ...options(dir),
        error: (m) => errors.push(m),
      });
      expect(result).toBe(1);
      expect(errors.join('\n')).toContain('--fix não é permitido');
      expect(readApplied(dir)).toEqual(['20261202000000_init']);
    });
  });

  describe('live Management API mode', () => {
    const liveEnv = { SUPABASE_ACCESS_TOKEN: 'test-token-not-a-secret' };

    function jsonResponse(body: unknown, status = 200): Response {
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    }

    it('matches an explicitly mapped suffix when the timestamps differ', async () => {
      const dir = tempDir();
      const fileName = '20261203000000_profile_report_fields';
      const liveName = '20261203030710_profile_report_fields';
      make(dir, [fileName], []);
      writeLiveMap(dir, { [fileName]: liveName });
      const logs: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () =>
            jsonResponse([{ version: '20261203030710', name: 'profile_report_fields' }]),
          log: (message) => logs.push(message),
        }),
      ).toBe(0);
      expect(logs.join('\n')).toContain('NÃO é o gate de release');
      expect(readApplied(dir)).toEqual([]);
    });

    it('rejects one live record consumed by an exact file and an explicitly mapped file', async () => {
      const dir = tempDir();
      const liveName = '20261203030710_profile_report_fields';
      const mappedFile = '20261203000000_profile_report_fields';
      make(dir, [mappedFile, liveName], []);
      writeLiveMap(dir, { [mappedFile]: liveName });
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () =>
            jsonResponse([{ version: '20261203030710', name: 'profile_report_fields' }]),
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(errors.join('\n')).toContain(mappedFile);
      expect(errors.join('\n')).toContain(liveName);
      expect(errors.join('\n')).toContain('um-para-um');
      expect(readApplied(dir)).toEqual([]);
    });

    it('rejects a live-map pair whose suffixes differ', () => {
      const dir = tempDir();
      make(dir, ['20261203000000_expected_table'], []);
      writeLiveMap(dir, {
        '20261203000000_expected_table': '20261203030710_different_table',
      });

      expect(() => readLiveMap(join(dir, 'live-map.json'))).toThrow('mesmo sufixo');
    });

    it('rejects two live-map entries pointing to the same live record', () => {
      const dir = tempDir();
      make(
        dir,
        ['20261203000000_profile_report_fields', '20261203010000_profile_report_fields'],
        [],
      );
      writeLiveMap(dir, {
        '20261203000000_profile_report_fields': '20261203030710_profile_report_fields',
        '20261203010000_profile_report_fields': '20261203030710_profile_report_fields',
      });

      expect(() => readLiveMap(join(dir, 'live-map.json'))).toThrow('mapeado mais de uma vez');
    });

    it('rejects duplicate names in allowMissingLive', () => {
      const dir = tempDir();
      const baseline = '20261202000000_init';
      make(dir, [baseline], []);
      writeLiveMap(dir, {}, [baseline, baseline]);

      expect(() => readLiveMap(join(dir, 'live-map.json'))).toThrow('nomes duplicados');
    });

    it('rejects a name present in both matches and allowMissingLive', () => {
      const dir = tempDir();
      const baseline = '20261202000000_init';
      make(dir, [baseline], []);
      writeLiveMap(dir, { [baseline]: baseline }, [baseline]);

      expect(() => readLiveMap(join(dir, 'live-map.json'))).toThrow(
        'não pode estar em matches e allowMissingLive',
      );
    });

    it('reports a divergence when the live suffix does not match the file suffix', async () => {
      const dir = tempDir();
      make(dir, ['20261203000000_expected_table'], []);
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () => jsonResponse([{ version: '20261203030710', name: 'different_table' }]),
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(errors.join('\n')).toContain('20261203000000_expected_table');
      expect(errors.join('\n')).toContain('20261203030710_different_table');
    });

    it('allows only the explicitly listed init and grants baselines without live pairs', async () => {
      const dir = tempDir();
      const files = ['20261202000000_init', '20261202010000_grants'];
      make(dir, files, []);
      writeLiveMap(dir, {}, files);

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () => jsonResponse([]),
        }),
      ).toBe(0);
      expect(readApplied(dir)).toEqual([]);
    });

    it('passes with exact version_name matches and uses the default project ref', async () => {
      const dir = tempDir();
      const files = ['20261202000000_init', '20261202010000_grants'];
      make(dir, files, []);
      const requests: Array<{ url: string; authorization: string | null }> = [];
      const fetchMock: typeof fetch = async (input, init) => {
        requests.push({
          url: String(input),
          authorization: new Headers(init?.headers).get('authorization'),
        });
        return jsonResponse([
          { version: '20261202000000', name: 'init' },
          { version: '20261202010000', name: 'grants' },
        ]);
      };

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: fetchMock,
        }),
      ).toBe(0);
      expect(requests).toEqual([
        {
          url: 'https://api.supabase.com/v1/projects/jmwykvyumdgeebaefmkx/database/migrations',
          authorization: 'Bearer test-token-not-a-secret',
        },
      ]);
      expect(readApplied(dir)).toEqual([]);
    });

    it('fails closed without SUPABASE_ACCESS_TOKEN and never calls fetch', async () => {
      const dir = tempDir();
      const files = ['20261202000000_init'];
      make(dir, files, files);
      let fetchCalled = false;
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: {},
          fetch: async () => {
            fetchCalled = true;
            return jsonResponse([]);
          },
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(fetchCalled).toBe(false);
      expect(errors.join('\n')).toContain('SUPABASE_ACCESS_TOKEN');
    });

    it('fails closed when the Management API returns an error, even if state.json matches', async () => {
      const dir = tempDir();
      const files = ['20261202000000_init'];
      make(dir, files, files);
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () => jsonResponse({ message: 'unavailable' }, 503),
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(errors.join('\n')).toContain('503');
      expect(errors.join('\n')).toContain('não será usado como fallback');
    });

    it('fails closed when the Management API cannot be reached', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () => {
            throw new Error('socket unavailable');
          },
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(errors.join('\n')).toContain('socket unavailable');
    });

    it('rejects an invalid API payload instead of treating it as an empty migration list', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () => jsonResponse({ migrations: [] }),
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(errors.join('\n')).toContain('resposta inválida');
    });

    it.each([[{ version: '20261202000000' }], [{ version: '', name: 'init' }]])(
      'rejects an array containing an invalid migration item: %j',
      async (item) => {
        const dir = tempDir();
        make(dir, ['20261202000000_init'], ['20261202000000_init']);
        const errors: string[] = [];

        expect(
          await main(['--live'], {
            ...options(dir),
            env: liveEnv,
            fetch: async () => jsonResponse([item]),
            error: (message) => errors.push(message),
          }),
        ).toBe(1);
        expect(errors.join('\n')).toContain('resposta inválida');
      },
    );

    it('rejects malformed JSON with HTTP 200 instead of falling back to state.json', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () =>
            new Response('[{"version":', {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }),
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(errors.join('\n')).toContain('resposta inválida');
    });

    it('treats a whitespace-only access token as missing without calling fetch', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      let fetchCalled = false;
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: { SUPABASE_ACCESS_TOKEN: '   ' },
          fetch: async () => {
            fetchCalled = true;
            return jsonResponse([]);
          },
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(fetchCalled).toBe(false);
      expect(errors.join('\n')).toContain('SUPABASE_ACCESS_TOKEN');
    });

    it('does not mask a new init migration as an old baseline with the same suffix', async () => {
      const dir = tempDir();
      make(dir, ['20261209000000_init'], ['20261209000000_init']);
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () => jsonResponse([{ version: '20261202000000', name: 'init' }]),
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(errors.join('\n')).toContain('20261209000000_init');
      expect(errors.join('\n')).toContain('não foi confirmada na Management API');
    });

    it('reports a remote migration whose file is absent by its full version_name', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      const errors: string[] = [];

      expect(
        await main(['--live'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () =>
            jsonResponse([
              { version: '20261202000000', name: 'init' },
              { version: '20261203000000', name: 'remote_only' },
            ]),
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(errors.join('\n')).toContain('20261203000000_remote_only');
      expect(errors.join('\n')).toContain('não existe no diretório');
    });

    it('allows a custom project ref and treats --supabase-ref as live mode', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], []);
      let requestedUrl = '';

      expect(
        await main(['--supabase-ref=abcdefghijklmnopqrst'], {
          ...options(dir),
          env: liveEnv,
          fetch: async (input) => {
            requestedUrl = String(input);
            return jsonResponse([{ version: '20261202000000', name: 'init' }]);
          },
        }),
      ).toBe(0);
      expect(requestedUrl).toContain('/projects/abcdefghijklmnopqrst/');
    });

    it('rejects an invalid project ref before calling fetch', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], ['20261202000000_init']);
      let fetchCalled = false;
      const errors: string[] = [];

      expect(
        await main(['--live', '--supabase-ref=../../other'], {
          ...options(dir),
          env: liveEnv,
          fetch: async () => {
            fetchCalled = true;
            return jsonResponse([]);
          },
          error: (message) => errors.push(message),
        }),
      ).toBe(1);
      expect(fetchCalled).toBe(false);
      expect(errors.join('\n')).toContain('ref do projeto inválido');
    });

    it('keeps live mode read-only by rejecting --apply and --fix without fetching', async () => {
      const dir = tempDir();
      make(dir, ['20261202000000_init'], []);
      let fetchCalled = false;
      const fetchMock: typeof fetch = async () => {
        fetchCalled = true;
        return jsonResponse([]);
      };

      expect(
        await main(['--live', '--apply=20261202000000_init.sql'], {
          ...options(dir),
          env: liveEnv,
          fetch: fetchMock,
        }),
      ).toBe(1);
      expect(
        await main(['--live', '--fix'], {
          ...options(dir),
          env: liveEnv,
          fetch: fetchMock,
        }),
      ).toBe(1);
      expect(fetchCalled).toBe(false);
      expect(readApplied(dir)).toEqual([]);
    });
  });
});
