// Boots every city biome, runs a short wave, screenshots it; fails on runtime errors.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const PORT = process.env.PORT || '5198'; const q = process.argv[2] || 'HIGH'; const cities = (process.argv[3] || 'metro,desert,port,industrial,european,suburb').split(','); const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', PORT, '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes(PORT)) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
try {
  for (const city of cities) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('pageerror', e => errors.push(`${city} pageerror: ${e.message}`)); page.on('console', m => { if (m.type() === 'error') errors.push(`${city} console: ${m.text()}`); });
    const t = Date.now();
    await page.goto(`http://localhost:${PORT}/?city=${city}&q=${q}&autostart`); await page.waitForFunction(() => window.game && window.game.time > 0.5, null, { timeout: 240000 });
    const info = await page.evaluate(() => { const g = window.game; document.getElementById('hud').classList.add('collapsed'); g.cams.yaw = 2.2; g.cams.pitch = 0.42; g.cams.dist = 1500; return `b=${g.city.buildings.length} calls=${g.renderer.info.render.calls} tris=${g.renderer.info.render.triangles}`; });
    await page.evaluate(() => window.game.stepSim(1)); await page.waitForTimeout(6000); await page.screenshot({ path: `${out}/city-${city}.png` });
    await page.evaluate(() => { const g = window.game; g.waves.preset = 'COMBINED'; g.waves.start(); });
    await page.evaluate(() => window.game.stepSim(40));
    await page.evaluate(() => { const g = window.game; const f = g.fx.fires[0]; if (f) { g.cams.eventCam(f.pos); } });
    await page.waitForTimeout(3000); await page.screenshot({ path: `${out}/city-${city}-action.png` });
    console.log(`✓ ${city} ${info} fps=${await page.evaluate(() => window.game.fps.toFixed(1))} (${Math.round((Date.now() - t) / 1000)} s)`);
    await page.close();
  }
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].slice(0, 20).join('\n')); process.exit(1); }
console.log('All cities OK');
