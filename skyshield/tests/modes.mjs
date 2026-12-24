// The two graphics modes: right default per device, choice is remembered, and the Normal phone mode stays light.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url); const { chromium } = require('playwright'); const P = '5168', URL_ = `http://localhost:${P}/`; let bad = 0; const ok = (c, m) => { console.log((c ? '✔ ' : '✖ ') + m); if (!c) bad++; };
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', P, '--strictPort'], { stdio: 'pipe' }); await new Promise(r => server.stdout.on('data', d => { if (String(d).includes(P)) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }; const picked = p => p.evaluate(() => document.querySelector('#qpick .on')?.dataset.q);
try {
  const ctx = await browser.newContext(phone); const p = await ctx.newPage(); p.on('pageerror', e => ok(false, 'page error ' + e.message));
  await p.goto(URL_); await p.waitForSelector('#qpick button'); ok(await p.locator('#qpick button').count() === 2, 'two modes on the start screen'); ok(await picked(p) === 'LOW', 'a phone starts on Normal phone');
  await p.evaluate(() => localStorage.setItem('skyshield.settings.v1', JSON.stringify({ quality: 'HIGH' }))); await p.reload(); await p.waitForSelector('#qpick button'); ok(await picked(p) === 'LOW', 'an old auto-picked heavy setting moves to Normal phone');
  await p.evaluate(() => localStorage.setItem('skyshield.settings.v1', JSON.stringify({ quality: 'HIGH', modeV: 1 }))); await p.reload(); await p.waitForSelector('#qpick button'); ok(await picked(p) === 'HIGH', 'a chosen High performance is respected on a phone');
  await p.locator('#qpick [data-q=LOW]').tap(); await p.locator('#enter').tap(); await p.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 90000 });
  const r = await p.evaluate(() => { const g = window.game, i = g.renderer.info; let std = 0; g.scene.traverse(o => { for (const m of [o.material].flat()) if (m?.isMeshStandardMaterial) std++; }); return { calls: i.render.calls, tris: i.render.triangles, tex: i.memory.textures, std, q: JSON.parse(localStorage.getItem('skyshield.settings.v1')).quality }; });
  console.log(JSON.stringify(r)); ok(r.q === 'LOW', 'tapping a mode is remembered'); ok(r.calls <= 330 && r.tris <= 250000 && r.tex <= 36, 'Normal phone stays within its weight limit'); ok(r.std === 0, 'no heavy materials in Normal phone');
  await ctx.close(); const d = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); await d.goto(URL_); await d.waitForSelector('#qpick button'); ok(await picked(d) === 'HIGH', 'a computer starts on High performance');
} finally { await browser.close(); server.kill(); }
console.log(bad ? `${bad} FAILED` : 'MODES OK'); process.exit(bad ? 1 : 0);
