import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const git = vi.hoisted(() => vi.fn());
const configFile = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFileSync: git }));
vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>();
  return {
    ...original,
    readFileSync: (path: Parameters<typeof original.readFileSync>[0], ...args: unknown[]) => {
      if (path instanceof URL && path.pathname.endsWith('/vercel.json')) return configFile();
      return Reflect.apply(original.readFileSync, undefined, [path, ...args]);
    },
  };
});

async function identity() {
  vi.resetModules();
  const { default: config } = await import('../vite.config');
  return (config as { define: Record<string, string> }).define;
}

describe('build identity', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('GITHUB_SHA', '');
    vi.stubEnv('SUN_BUILD_NUMBER', '');
    vi.stubEnv('VERCEL', '');
    git.mockReset();
    configFile.mockReset();
    configFile.mockReturnValue('{"a":1,"nested":{"x":true,"y":2}}');
    git.mockImplementation((_command, args: string[]) =>
      args[0] === 'status'
        ? ''
        : args[0] === 'show'
          ? '{"nested":{"y":2,"x":true},"a":1}'
          : 'local-sha',
    );
  });

  afterEach(() => vi.unstubAllEnvs());

  it('uses the local commit for a clean checkout', async () => {
    expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify('local-sha'));
    expect((await identity()).__SUN_BUILD__).toBe(JSON.stringify(''));
  });

  it('prefers Vercel over GitHub and includes the optional build number', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'local-sha');
    vi.stubEnv('GITHUB_SHA', 'github-sha');
    vi.stubEnv('SUN_BUILD_NUMBER', '42');
    const define = await identity();
    expect(define.__SUN_COMMIT__).toBe(JSON.stringify('local-sha'));
    expect(define.__SUN_BUILD__).toBe(JSON.stringify('42'));
  });

  it('uses GitHub when Vercel is absent', async () => {
    vi.stubEnv('GITHUB_SHA', 'local-sha');
    expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify('local-sha'));
  });

  it.each(['VERCEL_GIT_COMMIT_SHA', 'GITHUB_SHA'])(
    'hides a provider commit that differs from HEAD: %s',
    async (provider) => {
      vi.stubEnv(provider, 'different-sha');
      expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
    },
  );

  it('does not fall back to GitHub when Vercel differs from HEAD', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'different-sha');
    vi.stubEnv('GITHUB_SHA', 'local-sha');
    expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
  });

  it.each(['', 'VERCEL_GIT_COMMIT_SHA', 'GITHUB_SHA'])(
    'hides the commit in a dirty checkout with provider %s',
    async (provider) => {
      if (provider) vi.stubEnv(provider, 'provider-sha');
      git.mockReturnValue('?? changed-file');
      expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
    },
  );

  it('hides the commit when Git is unavailable, even with a provider', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'provider-sha');
    git.mockImplementation(() => {
      throw new Error('Git unavailable');
    });
    expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
  });

  describe('Vercel config normalization', () => {
    beforeEach(() => {
      vi.stubEnv('VERCEL', '1');
      vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'local-sha');
      git.mockImplementation((_command, args: string[]) =>
        args[0] === 'status'
          ? ' M vercel.json\n'
          : args[0] === 'show'
            ? '{"nested":{"y":2,"x":true},"a":1}'
            : 'local-sha',
      );
    });

    it('accepts only equivalent JSON despite whitespace and key order', async () => {
      expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify('local-sha'));
    });

    it.each(['{"a":2,"nested":{"x":true,"y":2}}', '{"a":1}', '{"a":1,"extra":true}', 'invalid'])(
      'hides the commit for changed or invalid config: %s',
      async (contents) => {
        configFile.mockReturnValue(contents);
        expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
      },
    );

    it.each([' M vercel.json\n?? extra\n', 'M  vercel.json\n', '?? other\n'])(
      'hides the commit for other or staged changes: %s',
      async (status) => {
        git.mockImplementation((_command, args: string[]) =>
          args[0] === 'status' ? status : 'local-sha',
        );
        expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
      },
    );

    it('hides the commit if the provider disagrees despite equivalent JSON', async () => {
      vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'different-sha');
      expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
    });

    it('hides the commit if reading the current config fails', async () => {
      configFile.mockImplementation(() => {
        throw new Error('unavailable');
      });
      expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
    });

    it('hides the commit if reading the committed config fails', async () => {
      git.mockImplementation((_command, args: string[]) => {
        if (args[0] === 'status') return ' M vercel.json\n';
        throw new Error('unavailable');
      });
      expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
    });

    it('does not make the exception outside Vercel', async () => {
      vi.stubEnv('VERCEL', '');
      expect((await identity()).__SUN_COMMIT__).toBe(JSON.stringify(''));
    });
  });
});
