// Captura en 2x cada tela del manifest (gen_extra.py) a ../png/.
// node docs/visual-reference/tools/render.cjs [slug ...]
const { chromium } = require('playwright');
const path = require('path');
const manifest = require('./manifest.json');
(async () => {
  const only = process.argv.slice(2);
  const browser = await chromium.launch();
  for (const s of manifest) {
    if (only.length && !only.some((o) => s.slug.startsWith(o))) continue;
    const [w, h] = s.size;
    const page = await browser.newPage({ viewport: { width: w, height: h + 48 }, deviceScaleFactor: 2 });
    await page.goto('file://' + path.resolve(__dirname, '../html', s.slug + '.html'));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    const out = path.resolve(__dirname, '../png', s.slug + '.png');
    if (s.full) await page.screenshot({ path: out, fullPage: true });
    else await page.locator('.frame').first().screenshot({ path: out });
    await page.close();
    console.log('ok', s.slug);
  }
  await browser.close();
})();
