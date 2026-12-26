// Gera as imagens da ficha da Play Store a partir do app de verdade, com dados inventados.
// Uso (na raiz do repositório, com `pnpm install` feito e o Playwright disponível):
//   node docs/play-store/tools/gerar.mjs [pasta-do-repo-na-versão-publicada]
// Para a ficha mostrar só o que o app Android já tem, aponte para um `git worktree` do commit da
// versão que está na loja. Sem o argumento, usa o código atual.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '..');
const web = join(resolve(process.argv[2] ?? join(here, '../../..')), 'apps/web');
const PORT = 5199;
const BASE = `http://localhost:${PORT}/tienda.html`;
const NOW = new Date('2026-12-16T10:00:00-03:00');

const INK = '#1D1B2C';
const SOL = '#FF7A1A';
const PAPER = '#F6F1E7';

const page = join(web, 'tienda.html');
const entry = join(web, 'src/tienda.tsx');
const raw = {};

async function open(browser, viewport, scale, opts) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    locale: 'es-PY',
    timezoneId: 'America/Asuncion',
  });
  const p = await context.newPage();
  await p.clock.setFixedTime(NOW);
  await p.goto(BASE);
  await p.waitForFunction(() => window.__sunStore?.db.accountId, null, { timeout: 60_000 });
  await p.waitForTimeout(1000);
  await p.evaluate((o) => window.__tiendaSeed(o), opts);
  return p;
}

async function go(p, route) {
  await p.goto(`${BASE}#/${route}`);
  await p.waitForTimeout(1000);
}

const PHONE = { width: 400, height: 765 };

async function captureAll(browser) {
  const shot = async (p, name) => {
    raw[name] = (await p.screenshot()).toString('base64');
  };
  await Promise.all([
    (async () => {
      const p = await open(browser, PHONE, 2, { overdue: true });
      await go(p, 'finanzas');
      await shot(p, 'finanzas');
      await go(p, 'guardias');
      await shot(p, 'guardias');
      await go(p, 'perfil');
      // A little taller, so the button at the bottom does not cut the row under it.
      await p.setViewportSize({ width: 448, height: 857 });
      await p.getByText('Hospital Lapacho').click();
      await p.waitForTimeout(1000);
      await shot(p, 'institucion');
    })(),
    (async () => {
      const p = await open(browser, PHONE, 2, {});
      await go(p, 'calendario');
      await shot(p, 'calendario');
      await go(p, 'registro');
      await shot(p, 'registro');
      await go(p, 'resumen');
      await shot(p, 'resumen');
      await p.mouse.move(200, 300);
      await p.mouse.wheel(0, 2000);
      await p.waitForTimeout(600);
      await shot(p, 'metas');
    })(),
    (async () => {
      const p = await open(browser, PHONE, 2, { dark: true });
      await go(p, 'calendario');
      await shot(p, 'oscuro');
    })(),
    (async () => {
      // Tablets: the bare screen, no captions (Google asks for no extra text on large screens).
      const p = await open(browser, { width: 1600, height: 900 }, 1.2, {});
      for (const [i, route] of ['calendario', 'resumen', 'finanzas', 'registro'].entries()) {
        await go(p, route);
        await p.screenshot({ path: join(out, 'tablet-10', `${i + 1}-${route}.png`) });
      }
    })(),
  ]);
}

const font = (file) =>
  `data:font/woff2;base64,${readFileSync(join(web, 'src/fonts', file)).toString('base64')}`;

const css = () => `
@font-face{font-family:B;font-weight:400 800;src:url(${font('bricolage-grotesque-latin.woff2')})}
@font-face{font-family:M;font-weight:400 800;src:url(${font('manrope-latin.woff2')})}
*{box-sizing:border-box;margin:0}body{overflow:hidden}`;

const mark = (size) =>
  `<svg width="${size}" height="${size}" viewBox="4 4 22 22"><circle cx="15" cy="15" r="11" fill="${SOL}"/><path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="${INK}"/></svg>`;

const PHONE_SHOTS = [
  ['calendario', 'Todas tus guardias en un solo calendario', 'ink'],
  ['registro', 'Cargá una guardia y mirá cuánto vas a generar', 'sol'],
  ['finanzas', 'Sabé quién ya pagó y quién te debe', 'ink'],
  ['resumen', 'Tu año, mes a mes, de un vistazo', 'sol'],
  ['institucion', 'Cada institución con sus propias tarifas', 'ink'],
  ['metas', 'Tu meta del mes y tus estadísticas', 'sol'],
  ['guardias', 'Cada guardia con su horario y su monto', 'ink'],
  ['oscuro', 'De noche, en modo oscuro', 'sol'],
];

const phoneHtml = ([name, caption, tone]) => {
  const ink = tone === 'ink';
  return `<style>${css()}
body{width:1080px;height:1920px;background:${ink ? INK : SOL};position:relative}
.sun{position:absolute;width:1240px;height:1240px;border-radius:50%;left:-80px;top:560px;background:${ink ? SOL : '#FFB27A'}}
h1{position:absolute;left:70px;right:70px;top:0;height:320px;display:flex;align-items:center;justify-content:center;text-align:center;font:800 76px/1.06 B;letter-spacing:-1.6px;word-spacing:3px;color:${ink ? PAPER : INK};text-wrap:balance}
img{position:absolute;left:140px;top:320px;width:800px;height:1530px;border-radius:52px;box-shadow:0 30px 80px rgba(29,27,44,.38)}
</style><div class="sun"></div><h1><span>${caption}</span></h1><img src="data:image/png;base64,${raw[name]}">`;
};

/** The Resumen sun: one ray per month. */
const rays = () =>
  [92, 78, 100, 84, 112, 96, 88, 118, 104, 124, 98, 132]
    .map((len, i) => {
      const last = i === 11;
      return `<rect x="-19" y="${-190 - len}" width="38" height="${len}" rx="19" transform="rotate(${i * 30})" ${last ? `fill="none" stroke="${SOL}" stroke-width="4" stroke-dasharray="10 9"` : `fill="${SOL}"`}/>`;
    })
    .join('');

const featureHtml = () => `<style>${css()}
body{width:1024px;height:500px;background:${INK};position:relative}
.t{position:absolute;left:72px;top:0;height:500px;width:500px;display:flex;flex-direction:column;justify-content:center;color:${PAPER}}
.t b{font:800 128px/1 B;letter-spacing:-4px}.t p{font:700 35px/1.25 M;letter-spacing:-.8px;margin-top:22px;color:#FFD9BC}
svg.s{position:absolute;right:-6px;top:-10px}</style>
<div class="t"><b>Sun</b><p>Tus guardias y tus cobros,<br>en orden</p></div>
<svg class="s" width="520" height="520" viewBox="-345 -345 690 690">${rays()}<circle r="158" fill="${SOL}"/><path transform="scale(14.36) translate(-15 -15)" d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="${INK}"/></svg>`;

/** Google wants a 32-bit PNG here: a canvas keeps the alpha channel, a screenshot drops it. */
async function icon(p) {
  const url = await p.evaluate(
    async ([svg, bg]) => {
      const img = new Image();
      img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 512, 512);
      ctx.drawImage(img, 68, 68, 376, 376);
      return canvas.toDataURL('image/png');
    },
    [mark(376).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'), INK],
  );
  writeFileSync(join(out, 'icono-512.png'), Buffer.from(url.split(',')[1], 'base64'));
}

async function compose(browser) {
  const p = await browser.newPage();
  const render = async (html, width, height, path) => {
    await p.setViewportSize({ width, height });
    await p.setContent(`<!doctype html><meta charset="utf-8">${html}`);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path });
  };
  for (const [i, s] of PHONE_SHOTS.entries())
    await render(phoneHtml(s), 1080, 1920, join(out, 'telefono', `${i + 1}-${s[0]}.png`));
  await render(featureHtml(), 1024, 500, join(out, 'imagen-destacada-1024x500.png'));
  await icon(p);
}

for (const dir of ['telefono', 'tablet-10']) mkdirSync(join(out, dir), { recursive: true });
copyFileSync(join(here, 'tienda.tsx'), entry);
writeFileSync(
  page,
  '<!doctype html><html lang="es-PY"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/src/tienda.tsx"></script></body></html>',
);
const vite = spawn(
  process.execPath,
  [join(web, 'node_modules/vite/bin/vite.js'), '--port', String(PORT), '--strictPort'],
  { cwd: web, stdio: ['ignore', 'pipe', 'inherit'] },
);
let browser;
try {
  await new Promise((ok, fail) => {
    vite.stdout.on('data', (chunk) => String(chunk).includes('ready in') && ok());
    vite.on('exit', () => fail(new Error('O Vite não abriu.')));
  });
  browser = await chromium.launch();
  await captureAll(browser);
  await compose(browser);
} finally {
  await browser?.close();
  vite.kill();
  rmSync(page, { force: true });
  rmSync(entry, { force: true });
}
