import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import process from 'node:process';
import { Buffer } from 'node:buffer';
const repo = process.argv[2];
const web = path.join(repo, 'apps/web');
const own = web;
const req = createRequire(path.join(web, 'package.json'));
const viteEntry = req.resolve('vite');
const { createServer } = await import(pathToFileURL(viteEntry).href);
const fonts = {
  name: 'qa-font-data-uri',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.endsWith('.ttf?url') && importer) {
      return `qa-font:${path.resolve(path.dirname(importer), source.slice(0, -4))}`;
    }
  },
  load(id) {
    if (!id.startsWith('qa-font:')) return;
    const fontPath = id.slice('qa-font:'.length);
    return `export default ${JSON.stringify(`data:font/ttf;base64,${fs.readFileSync(fontPath).toString('base64')}`)};`;
  },
};
const mockStore = {
  name: 'qa-empty-store',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === '../data/store' && importer?.endsWith('/src/pdf/informeModel.ts'))
      return '\0qa-empty-store';
  },
  load(id) {
    if (id === '\0qa-empty-store')
      return `export const EMPTY_REPORT_INFO = { legalName:'', sector:'', contactName:'', contactRole:'', contact:'', address:'', ruc:'' };`;
  },
};
const server = await createServer({
  configFile: false,
  root: web,
  envDir: path.join(own, 'empty-env'),
  plugins: [fonts, mockStore],
  resolve: {
    alias: {
      '@sun/core': path.join(repo, 'packages/core/src/index.ts'),
      '@sun/i18n': path.join(repo, 'packages/i18n/src/index.ts'),
      '@sun/data': path.join(repo, 'packages/data/src/index.ts'),
    },
  },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, fs: { allow: [repo, own] } },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const [pdfModule, model, core, i18n] = await Promise.all([
    server.ssrLoadModule('/src/pdf/generate.ts'),
    server.ssrLoadModule('/src/pdf/informeModel.ts'),
    server.ssrLoadModule('/../../packages/core/src/index.ts'),
    server.ssrLoadModule('/../../packages/i18n/src/index.ts'),
  ]);
  const inst = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Institución ficticia Ñandutí',
    color: '#0D9488',
    rates: {
      diurna: { semana: 50000, finde: 58000, feriado: 80000 },
      nocturna: { semana: 60000, finde: 68000, feriado: 90000 },
    },
    times: { diurna: { start: '07:00', end: '19:00' }, nocturna: { start: '19:00', end: '07:00' } },
    diaPago: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
  };
  const ctx = { holidays: core.holidayLookup('PY') };
  const guardia = core.createGuardia(
    inst,
    {
      date: '2026-12-02',
      start: '07:00',
      end: '19:00',
      bonificacion: 50000,
      note: 'FICTICIO: atención, ñandutí, acción, € ₲ 1.250.000; glyph-test \u{10FFFF}',
    },
    ctx,
  );
  const prefs = {
    profession: 'Profesión ficticia',
    city: 'Ciudad ficticia',
    regProf: 'REG-FICTICIO-001',
    ci: 'CI-FICTICIO',
    phone: '+595 000 000 000',
    email: 'qa@example.invalid',
    institutionInfo: {
      [inst.id]: {
        legalName: 'Razón social ficticia S.A.',
        sector: 'Sector ficticio',
        contactName: 'Contacto Ficticio',
        contactRole: 'Administración',
        contact: 'contacto@example.invalid',
        address: 'Dirección ficticia 123',
        ruc: '80000000-0',
      },
    },
  };
  const data = model.buildInforme({
    period: '2026-12',
    institution: inst,
    guardias: [guardia],
    batches: [],
    prefs,
    displayName: 'Dra. Ficticia Ñandutí',
  });
  const t = i18n.createTranslator('PY');
  // Vite's Node-side compiler uses replaceAll; load the component before simulating the browser.
  const { InformePdf } = await server.ssrLoadModule('/src/pdf/InformePdf.tsx');
  const { pdf } = await import(pathToFileURL(req.resolve('@react-pdf/renderer')).href);
  const { createElement } = req('react');
  const { container } = pdf(createElement(InformePdf, { data, t, generated: '12/12/2026' }));
  // Manrope lacks ₲. Check all embedded currency symbols as well as the formula.
  const strings = new Set();
  function readText(node, family) {
    const font = node.style?.fontFamily ?? family;
    if (node.type === 'TEXT_INSTANCE') {
      if (node.value.includes('₲') && font !== 'Bricolage') return node.value.split('₲').join('?');
      return node.value;
    }
    const text = node.children.map((child) => readText(child, font)).join('');
    if (node.type === 'TEXT') strings.add(text);
    return text;
  }
  readText(container.document);
  for (const label of [
    t.t('pdf.inMillions'),
    t.t('pdf.millions'),
    t.t('pdf.bonificacionTag', { amount: t.money(50000) }),
    t.t('pdf.suggestedWithBonus'),
  ]) {
    if (!strings.has(label)) throw new Error('Missing or incorrectly rendered label: ' + label);
  }
  const missing = process.argv[3] ?? 'all';
  if (missing === 'all' || missing === 'at') delete Array.prototype.at;
  if (missing === 'all' || missing === 'hasOwn') delete Object.hasOwn;
  if (missing === 'all' || missing === 'replaceAll') delete String.prototype.replaceAll;
  const blob = await pdfModule.renderInformeBlob(data, t, new Date('2026-12-12T12:00:00Z'));
  const bytes = Buffer.from(await blob.arrayBuffer());
  if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) || !bytes.includes(Buffer.from('%%EOF')))
    throw new Error('PDF structure markers missing');
  const out = null;
  process.stdout.write(
    JSON.stringify({
      ok: true,
      bytes: bytes.length,
      pages: (bytes.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length,
      output: out,
      atUnavailable: typeof Array.prototype.at === 'undefined',
    }) + '\n',
  );
} finally {
  await server.close();
}
