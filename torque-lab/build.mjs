// Joins src/ into one self-contained file: torque-lab.html
// Usage: node torque-lab/build.mjs
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = await build({
  entryPoints: [at('src/main.js')],
  bundle: true,
  format: 'esm',
  target: 'es2020',
  external: ['three', 'three/*'],
  charset: 'utf8',
  write: false,
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = await readFile(at('src/ui/style.css'), 'utf8');
const shell = await readFile(at('src/shell.html'), 'utf8');
const html = shell.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);
await writeFile(at('torque-lab.html'), html);
console.log(`torque-lab.html  ${(html.length / 1024).toFixed(0)} KB`);
