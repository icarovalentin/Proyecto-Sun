import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const git = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFileSync: git }));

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
    git.mockReset();
    git.mockImplementation((_command, args: string[]) => (args[0] === 'status' ? '' : 'local-sha'));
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
});
