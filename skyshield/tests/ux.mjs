// UX regression test on an emulated tablet: wave reaches the city fast, panel slide/resize/dock, FLY hangar, zoom look.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium, devices } = require('playwright');
const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5192', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5192')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'], deviceScaleFactor: 1 }); const page = await ctx.newPage(); const errors = [];
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (f, a) => page.evaluate(f, a); const ok = (c, m) => { console.log(c ? '✓' : '✖', m); if (!c) errors.push('ASSERT ' + m); };
try {
  await page.goto('http://localhost:5192/?city=metro&q=HIGH&autostart'); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 240000 });
  // wave: threats must reach the city within ~40 s of sim time
  await ev(() => { const g = window.game; g.settings.npc = 'DISABLED'; g.defense.ciwsAuto = false; g.waves.preset = 'COMBINED'; g.waves.start(); g.stepSim(30, 0.05); });
  const near = await ev(() => { const g = window.game; return g.threats.active.filter(t => t.t > 0 && Math.hypot(t.pos.x, t.pos.z) < g.city.half + 800).length; });
  ok(near > 0, `threats over/near the city after 30 s (${near})`);
  ok(await ev(() => window.game.threats.active.some(t => t.beacon && t.beacon.visible)), 'threat beacons visible from command view');
  await ev(() => { window.game.cams.snap(); }); await page.waitForTimeout(4000); await page.screenshot({ path: `${out}/ux-wave-beacons.png` });
  // panel: close via pull tab, reopen, drag-resize, dock right
  const open0 = await ev(() => window.game.settings.panelOpen);
  await page.tap('#phandle'); ok(await ev((o) => window.game.settings.panelOpen !== o, open0), 'pull tab toggles the panel');
  if (!(await ev(() => window.game.settings.panelOpen))) await page.tap('#phandle');
  const w0 = await ev(() => document.getElementById('panel').getBoundingClientRect().width);
  const hb = await page.locator('#phandle').boundingBox(); await page.mouse.move(hb.x + 14, hb.y + 40); await page.mouse.down(); await page.mouse.move(hb.x + 134, hb.y + 40, { steps: 6 }); await page.mouse.up();
  const w1 = await ev(() => document.getElementById('panel').getBoundingClientRect().width); ok(w1 > w0 + 80, `drag resizes the panel (${Math.round(w0)} → ${Math.round(w1)} px)`);
  await page.tap('#dockbtn'); ok(await ev(() => document.getElementById('panel').getBoundingClientRect().left > innerWidth / 2), 'dock moves the panel to the right side');
  await page.screenshot({ path: `${out}/ux-panel-right.png` });
  await page.tap('#pclose'); ok(await ev(() => !window.game.settings.panelOpen), '✕ closes the panel'); await page.tap('#dockbtn').catch(() => {});
  await ev(() => { window.game.settings.panelRight = false; window.game.ui.applyLayout(); });
  await page.tap('#rhandle'); ok(await ev(() => getComputedStyle(document.getElementById('right')).display === 'none'), 'radar column hides'); await page.tap('#rhandle');
  // FLY → hangar → fly
  await page.tap('#flybtn'); ok(await ev(() => !!document.querySelector('#modal:not(.hidden) .hangar')), 'FLY opens the drone hangar');
  await page.screenshot({ path: `${out}/ux-hangar.png` });
  await page.tap('button[data-hangar="jetdrone"]'); ok(await ev(() => window.game.pilot.active && window.game.pilot.th.kind === 'jetdrone'), 'picking a drone starts flying it');
  await page.tap('#pexit'); await page.tap('button[data-cam="pilot"]'); ok(await ev(() => !!document.querySelector('#modal:not(.hidden) .hangar')), '“8 Pilot” also opens the hangar');
  await ev(() => document.querySelector('button[data-act="closemodal"]').click());
  // zoomed-in look
  await ev(() => { const g = window.game; g.waves.end(false); document.getElementById('modal').classList.add('hidden'); g.cams.set('orbit'); g.cams.target.set(0, 0, 0); g.cams.dist = 60; g.cams.snap(); });
  await page.waitForTimeout(5000); await page.screenshot({ path: `${out}/ux-zoom.png` });
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('ux OK');
