// Local server with the same security headers as Netlify. http://localhost:8080
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const APP = fileURLToPath(new URL('../app/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
export async function serve(port = 8080) {
  const rules = (await readFile(`${APP}_headers`, 'utf8')).split('\n/sw.js')[0].split('\n').slice(1).map((l) => l.trim().split(/:\s(.*)/)).filter((r) => r[1] && !r[0].startsWith('Strict'));
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    try {
      const file = join(APP, path === '/' ? 'index.html' : path);
      const body = await readFile(file);
      res.writeHead(200, { ...Object.fromEntries(rules), 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(body);
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise((r) => server.listen(port, r));
  return server;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await serve(); console.log('http://localhost:8080'); }
