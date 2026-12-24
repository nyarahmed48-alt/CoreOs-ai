// Daytime glare check: fraction of near-white pixels in 6 views at 3 hours. Fails above the limit.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const out = 'tests/shots'; mkdirSync(out, { recursive: true }); const tag = process.argv[2] || 'now'; const LIMIT = 0.03;
const PORT = process.env.PORT || '5181';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', PORT, '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes(PORT)) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } }); const errors = [];
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
let worst = 0, darkest = 255;
try {
  await page.goto('http://localhost:' + PORT + '/?city=metro&q=' + (process.argv[3] || 'HIGH') + '&autostart'); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 120000 });
  await page.addStyleTag({ content: '#hud,#boot{display:none!important}' });
  for (const h of [9, 12.5, 16.2]) for (const v of ['sun', 'away', 'street']) {
    await page.evaluate(([h, v]) => { const g = window.game; g.settings.dynamicRes = false; g.sky.setTime(h); g.sky.update(0.05); const s = g.sky.sunDir; const yaw = Math.atan2(s.x, s.z) + (v === 'away' ? Math.PI : 0);
      g.cams.set('free'); g.camera.position.set(v === 'street' ? 6 : 0, v === 'street' ? 4 : 330, v === 'street' ? 6 : 0); g.cams.yaw = yaw; g.cams.pitch = v === 'sun' ? 0.12 : v === 'away' ? -0.25 : 0.1; g.cams.snap(); }, [h, v]);
    await page.waitForTimeout(1500); const buf = await page.screenshot({ path: `${out}/glare-${tag}-${h}-${v}.png` });
    const f = await page.evaluate(async b => { const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0, m = 0; for (let k = 0; k < d.length; k += 4) { if (Math.min(d[k], d[k + 1], d[k + 2]) > 238) n++; m += (d[k] + d[k + 1] + d[k + 2]) / 3; } return [n / (d.length / 4), m / (d.length / 4)]; }, buf.toString('base64'));
    worst = Math.max(worst, f[0]); darkest = Math.min(darkest, f[1]); console.log(`${h}h ${v}: ${(f[0] * 100).toFixed(1)}% blown out, mean ${f[1].toFixed(0)}`);
  }
} finally { await browser.close(); server.kill(); }
if (errors.length) console.log('ERRORS ' + errors.join('\n')); if (worst > LIMIT) console.log(`✖ worst ${(worst * 100).toFixed(1)}% > ${LIMIT * 100}%`);
if (darkest < 60) console.log(`✖ too dark: darkest view averages ${darkest.toFixed(0)}/255`);
if (errors.length || worst > LIMIT || darkest < 60) process.exit(1); console.log('glare OK');
