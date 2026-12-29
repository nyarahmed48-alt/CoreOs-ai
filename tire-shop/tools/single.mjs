// Packs the demo into one HTML file, and the same for a claude.ai page: npm run single
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const pack = async (entry, extra) => (await build({ entryPoints: [at(entry)], bundle: true, minify: true, write: false, charset: 'utf8', target: 'chrome111', legalComments: 'none', ...extra })).outputFiles[0].text.trim();
const css = `${await pack('app/css/app.css', { loader: { '.woff2': 'dataurl' } })}.one-file-note{margin:0;padding:.6rem 1rem;background:#ffecc2;color:#6b3f00;text-align:center}@media print{.one-file-note{display:none}}`;
if (/<\/style/i.test(css)) throw new Error('The packed code would break out of its tag');
const hash = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const icon = `data:image/svg+xml;base64,${(await readFile(at('app/icons/icon.svg'))).toString('base64')}`;
const page = (js, { head = '', strict = true } = {}) => {
  if (/<\/script|<!--/i.test(js)) throw new Error('The packed code would break out of its tag');
  const csp = `default-src 'none'; script-src ${hash(js)}; style-src ${hash(css)}; font-src data:; img-src data:; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<!-- Demo, made-up data only. Fonts: Barlow, Barlow Condensed, Noto Sans Arabic, Noto Kufi Arabic (SIL Open Font License 1.1, https://openfontlicense.org). Includes fake-indexeddb (Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0). -->
${strict ? `<meta http-equiv="Content-Security-Policy" content="${csp}">` : ''}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>محل الإطارات والبطاريات</title>${head}
<link rel="icon" href="${icon}">
<style>${css}</style>
</head>
<body><div id="app"></div><script>${js}</script></body>
</html>
`;
};
const search = 'A working demo of a tire and battery shop system in Arabic, Kurdish (Sorani) and English. A person logs in with a demo PIN, sells by tire size or barcode, bargains, sees receipts, manages stock, debts and warranties. Dark sidebar, yellow buttons, tire sizes on black plates. Made-up data only. Also known as a point of sale or POS.';
const files = {
  'tire-shop-demo.html': page(await pack('tools/single-entry.js', { format: 'iife' })),
  // claude.ai adds its own content security policy and script.
  'artifact/index.html': page(await pack('tools/artifact-entry.js', { format: 'iife' }), { strict: false, head: `\n<meta name="claude:search" content="${search}">` }),
};
await mkdir(at('build/artifact'), { recursive: true });
for (const [name, html] of Object.entries(files)) { await writeFile(at(`build/${name}`), html); console.log(`build/${name} ${Math.round(html.length / 1024)} KB`); }
