import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '..', '..', '..');

interface VercelHeaderRule {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

interface VercelConfig {
  headers?: VercelHeaderRule[];
}

function parseCsp(csp: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const rawPart of csp.split(';')) {
    const part = rawPart.trim();
    if (!part) continue;
    const [name, ...tokens] = part.split(/\s+/);
    if (!name) continue;
    expect(directives.has(name), `duplicate CSP directive "${name}"`).toBe(false);
    directives.set(name, tokens);
  }
  return directives;
}

function extractInlineScripts(html: string): string[] {
  const scripts: string[] = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    if (!/\bsrc\s*=/i.test(attrs) && body.trim().length > 0) {
      scripts.push(body);
    }
  }
  return scripts;
}

function sha256CspHash(scriptBody: string): string {
  const lf = scriptBody.replace(/\r\n/g, '\n');
  const digest = createHash('sha256').update(lf, 'utf8').digest('base64');
  return `'sha256-${digest}'`;
}

describe('F0-9 release security headers and CI audit', () => {
  it('enforces a hardened Content-Security-Policy in vercel.json compatible with Vite, PWA, PDF, Supabase and Sentry', () => {
    const vercel = JSON.parse(
      readFileSync(resolve(repoRoot, 'vercel.json'), 'utf8'),
    ) as VercelConfig;
    const rules = vercel.headers ?? [];
    expect(rules).toHaveLength(1);
    expect(rules[0]?.source).toBe('/(.*)');

    const headers = new Map(rules[0]?.headers.map((h) => [h.key, h.value]));
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    expect(headers.get('Permissions-Policy')).toContain('microphone=()');

    const cspValue = headers.get('Content-Security-Policy');
    expect(cspValue).toBeTruthy();
    const csp = parseCsp(cspValue!);

    expect(csp.get('default-src')).toEqual(["'self'"]);

    const scriptSrc = csp.get('script-src') ?? [];
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).toContain("'wasm-unsafe-eval'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");

    expect(csp.get('style-src')).toEqual(
      expect.arrayContaining(["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com']),
    );
    expect(csp.get('font-src')).toEqual(
      expect.arrayContaining(["'self'", 'data:', 'https://fonts.gstatic.com']),
    );
    expect(csp.get('img-src')).toEqual(expect.arrayContaining(["'self'", 'data:', 'blob:']));
    expect(csp.get('connect-src')).toEqual(
      expect.arrayContaining([
        "'self'",
        'data:',
        'blob:',
        'https://jmwykvyumdgeebaefmkx.supabase.co',
        'wss://jmwykvyumdgeebaefmkx.supabase.co',
        'https://*.ingest.sentry.io',
        'https://*.ingest.us.sentry.io',
      ]),
    );
    // Any other Supabase project is somebody else's: an injected script must not reach it.
    expect(cspValue).not.toContain('*.supabase.co');
    expect(csp.get('worker-src')).toEqual(["'self'"]);
    expect(csp.get('manifest-src')).toEqual(["'self'"]);
    expect(csp.get('frame-src')).toEqual(["'none'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
  });

  it('keeps web HTML pages free of unallowlisted inline scripts and hashes docs/plano.html', () => {
    const noInlinePages = [
      'apps/web/index.html',
      'apps/web/public/privacidad.html',
      'apps/web/public/terminos.html',
      'apps/web/public/borrar.html',
    ];
    for (const relPath of noInlinePages) {
      const html = readFileSync(resolve(repoRoot, relPath), 'utf8');
      expect(extractInlineScripts(html), `${relPath} must not contain inline scripts`).toEqual([]);
    }

    const planoHtml = readFileSync(resolve(repoRoot, 'docs/plano.html'), 'utf8');
    const planoScripts = extractInlineScripts(planoHtml);
    expect(planoScripts).toHaveLength(1);
    const expectedHash = sha256CspHash(planoScripts[0]!);

    const vercel = JSON.parse(
      readFileSync(resolve(repoRoot, 'vercel.json'), 'utf8'),
    ) as VercelConfig;
    const cspValue =
      vercel.headers?.[0]?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    const scriptSrc = parseCsp(cspValue).get('script-src') ?? [];
    expect(scriptSrc).toContain(expectedHash);
  });

  it('wires dependency security auditing in package.json, CI and scheduled workflow', () => {
    const pkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.audit).toBe('pnpm audit --audit-level high');

    const ci = readFileSync(resolve(repoRoot, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toMatch(/permissions:\s*\r?\n\s+contents:\s*read/);
    expect(ci).toContain('pnpm audit --audit-level high');

    const scheduled = readFileSync(
      resolve(repoRoot, '.github/workflows/security-audit.yml'),
      'utf8',
    );
    expect(scheduled).toMatch(/schedule:/);
    expect(scheduled).toMatch(/workflow_dispatch:/);
    expect(scheduled).toMatch(/permissions:\s*\r?\n\s+contents:\s*read/);
    expect(scheduled).toContain('node-version-file: .nvmrc');
    expect(scheduled).toContain('pnpm audit --audit-level high');
  });
});
