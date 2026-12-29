import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = resolve(webRoot, '..', '..', 'docs');
const distDir = resolve(webRoot, 'dist');

mkdirSync(distDir, { recursive: true });
copyFileSync(resolve(docsDir, 'plano.html'), resolve(distDir, 'plano.html'));
copyFileSync(resolve(docsDir, 'plan.json'), resolve(distDir, 'plan.json'));

// Static screen references (Solsticio), published at /desenhos for the owner to review.
const visualDir = resolve(docsDir, 'visual-reference');
cpSync(resolve(visualDir, 'html'), resolve(distDir, 'desenhos', 'html'), { recursive: true });
cpSync(resolve(visualDir, 'png'), resolve(distDir, 'desenhos', 'png'), { recursive: true });

// Auth e-mail templates (supabase/templates), previewed at /desenhos/emails with sample values.
const templatesDir = resolve(webRoot, '..', '..', 'supabase', 'templates');
const emailsOut = resolve(distDir, 'desenhos', 'emails');
mkdirSync(emailsOut, { recursive: true });
const sample = {
  '{{ .ConfirmationURL }}': 'https://sunguardias.vercel.app/',
  '{{ .Email }}': 'laura.gimenez@correo.com',
  '{{ .NewEmail }}': 'laura.nueva@correo.com',
  '{{ .OldEmail }}': 'laura.anterior@correo.com',
  '{{ .Token }}': '482913',
  'https://sunguardias.vercel.app/icon-192.png': '/icon-192.png',
};
const emails = readdirSync(templatesDir)
  .filter((f) => f.endsWith('.html'))
  .sort();
for (const file of emails) {
  const source = readFileSync(resolve(templatesDir, file), 'utf8');
  // Plain-text copy of the real template, ready to paste into Supabase > Authentication > Emails.
  writeFileSync(resolve(emailsOut, file.replace('.html', '.txt')), source);
  let html = source;
  for (const [from, to] of Object.entries(sample)) html = html.split(from).join(to);
  writeFileSync(resolve(emailsOut, file), html);
}
const links = emails
  .map((f) => {
    const name = f.replace('.html', '');
    return `<li><a href="${f}">${name}</a> · <a href="${name}.txt">código para pegar</a></li>`;
  })
  .join('');
writeFileSync(
  resolve(emailsOut, 'index.html'),
  `<!doctype html><html lang="es"><head><meta charset="utf-8" /><title>Sun · Correos</title></head>` +
    `<body style="font-family: Arial, sans-serif; background: #f6f1e7; color: #1d1b2c; padding: 24px">` +
    `<h1>Correos de la cuenta</h1><ul>${links}</ul></body></html>`,
);
