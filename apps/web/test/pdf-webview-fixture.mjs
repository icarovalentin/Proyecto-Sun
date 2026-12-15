import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { log } from 'node:console';

const require = createRequire(resolve(process.argv[2], 'apps/web/package.json'));
const React = require('react');
if (process.argv[3] === 'import') delete Object.hasOwn;
const { pdf, Document, Page, Text, TextInput, Checkbox } = await import(
  pathToFileURL(require.resolve('@react-pdf/renderer')).href
);
const doc = React.createElement(
  Document,
  null,
  React.createElement(
    Page,
    null,
    ...(process.argv[3] === 'form'
      ? [
          React.createElement(TextInput, {
            key: 'input',
            name: 'nome',
            style: { width: 100, height: 20 },
          }),
          React.createElement(Checkbox, {
            key: 'check',
            name: 'ok',
            style: { width: 20, height: 20 },
          }),
        ]
      : [React.createElement(Text, { key: 'text' }, 'Informe: atención ₲ 1.250.000 \u{10FFFF}')]),
  ),
);

// The subprocess confines this compatibility simulation to the PDF renderer.
delete Array.prototype.at;
const stream = await pdf(doc).toBuffer();
const chunks = [];
for await (const chunk of stream) chunks.push(chunk);
const bytes = Buffer.concat(chunks);
if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('Invalid PDF header');
log(`PDF válido: ${bytes.length} bytes`);
