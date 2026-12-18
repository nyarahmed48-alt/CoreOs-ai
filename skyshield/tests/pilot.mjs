// Pilot mode test on an emulated Android tablet (touch): launch drones, fly with the on-screen stick, strike, bomb.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium, devices } = require('playwright');
const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5195', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5195')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const tab = devices['Galaxy Tab S4 landscape'];
const ctx = await browser.newContext({ ...tab, deviceScaleFactor: 1 }); const page = await ctx.newPage(); const errors = [];
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (f, a) => page.evaluate(f, a); const ok = (c, m) => { if (!c) { errors.push('ASSERT ' + m); console.log('✖', m); } else console.log('✓', m); };
try {
  await page.goto(`http://localhost:5195/?city=metro&q=LOW&autostart`); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 240000 });
  await ev(() => document.querySelector('#hud').classList.remove('collapsed'));
  await ev(() => { window.game.pilot.hostile = false; });
  await page.tap('button[data-tab="ATTACK"]'); await page.tap('button[data-pilot="loiter"]');
  ok(await ev(() => window.game.pilot.active && window.game.cams.mode === 'pilot'), 'tapping LOITER starts pilot mode with pilot camera');
  await ev(() => { window.game.pilot.hostile = false; window.game.pilot.th.pos.y = 650; });
  ok(await ev(() => !document.querySelector('#pilot').classList.contains('hidden')), 'touch HUD visible');
  const y0 = await ev(() => window.game.pilot.yaw); const p0 = await ev(() => window.game.pilot.th.pos.toArray());
  // hold the stick right+up with a pointer drag
  const box = await page.locator('#stick').boundingBox(); const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + box.width * 0.45, cy - box.height * 0.3, { steps: 4 });
  ok(await ev(() => window.game.pilot.stick.x > 0.5 && window.game.pilot.stick.y > 0.3), 'stick input registered');
  await ev(() => window.game.stepSim(3, 0.05));
  await page.mouse.up();
  ok(await ev(() => window.game.pilot.active), 'drone still flying ' + await ev(() => window.game.pilot.th?.lostTo ?? ''));
  const r = await ev(() => ({ yaw: window.game.pilot.yaw, pos: window.game.pilot.th.pos.toArray(), stick: window.game.pilot.stick.x }));
  ok(r.yaw < y0 - 0.5, `drone turned (yaw ${y0.toFixed(2)} → ${r.yaw.toFixed(2)})`); ok(r.pos[1] > p0[1] + 10, `drone climbed (${p0[1].toFixed(0)} → ${r.pos[1].toFixed(0)} m)`); ok(r.stick === 0, 'stick recentres on release');
  // throttle slider to max
  const tb = await page.locator('#throttle').boundingBox(); await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2); await page.mouse.down(); await page.mouse.move(tb.x + tb.width / 2, tb.y + 2, { steps: 3 }); await page.mouse.up();
  ok(await ev(() => window.game.pilot.throttle > 0.95), 'throttle slider works');
  await page.tap('#pcam'); ok(await ev(() => window.game.pilot.fpv), 'CAM toggles FPV');
  await ev(() => window.game.stepSim(0.5)); await page.waitForTimeout(3000); await page.screenshot({ path: `${out}/pilot-fpv.png` });
  await page.tap('#pcam'); await ev(() => { window.game.cams.snap(); }); await page.waitForTimeout(3000); await page.screenshot({ path: `${out}/pilot-chase.png` });
  // dive into the city and strike
  const imp0 = await ev(() => window.game.threats.stats.impacts);
  await ev(() => { const g = window.game; const t = g.pilot.th; const b = g.city.buildings.sort((a, b) => b.def.h - a.def.h)[3]; t.pos.set(b.def.x - 300, b.def.h + 60, b.def.z); g.pilot.yaw = Math.PI / 2; g.pilot.pitch = -0.2; });
  await page.tap('#pfire');
  ok(await ev(() => !window.game.pilot.th?.alive), 'STRIKE detonates the kamikaze drone'); ok(await ev((i) => window.game.threats.stats.impacts > i, imp0), 'impact registered');
  await ev(() => window.game.stepSim(4)); ok(await ev(() => !window.game.pilot.active && document.querySelector('#pilot').classList.contains('hidden')), 'HUD closes after drone is lost');
  // heavy UAV: drop guided bombs on the crosshair
  await ev(() => { window.game.pilot.th = undefined; window.game.pilot.launch('heavy'); window.game.pilot.hostile = false; });
  await ev(() => { const g = window.game; g.pilot.th.pos.set(0, 700, -900); g.pilot.yaw = 0; g.pilot.pitch = 0; g.pilot.fpv = true; g.stepSim(0.3); g.cams.snap(); });
  await page.waitForTimeout(2500);
  const bombs0 = await ev(() => window.game.pilot.th.bombs); const launched0 = await ev(() => window.game.threats.stats.launched);
  await page.tap('#pfire'); await page.tap('#pfire');
  ok(await ev(([b, l]) => window.game.pilot.th.bombs === b - 2 && window.game.threats.stats.launched === l + 2, [bombs0, launched0]), 'two glide bombs released');
  await ev(() => window.game.stepSim(30)); ok(await ev(() => window.game.threats.active.filter(t => t.kind === 'bomb').length === 0), 'bombs reached their targets');
  ok(await ev(() => window.game.pilot.th.alive && !window.game.pilot.th.detected), 'defences ignore you when "target me" is off');
  await page.tap('#pexit'); ok(await ev(() => !window.game.pilot.active && window.game.cams.mode === 'orbit'), 'EXIT returns control to command view');
  // take over a drone already flying
  await ev(() => { const g = window.game; g.settings.npc = 'DISABLED'; g.defense.ciwsAuto = false; g.waves.spawnManual('jetdrone', 1); g.stepSim(2, 0.05); g.selected = g.threats.active.find(t => t.kind === 'jetdrone'); });
  await page.tap('button[data-tab="ATTACK"]').catch(() => {}); await ev(() => document.querySelector('#hud').classList.remove('collapsed')); await page.tap('button[data-tab="ATTACK"]'); await page.tap('button[data-act="takesel"]');
  console.log('debug', await ev(() => { const g = window.game; return JSON.stringify({ sel: g.selected?.label, alive: g.selected?.alive, th: g.pilot.th?.label, feed: [...document.querySelectorAll('#feed .toast')].slice(0, 3).map(t => t.textContent) }); }));
  ok(await ev(() => window.game.pilot.th?.kind === 'jetdrone'), 'take control of selected in-flight drone');
  // keyboard (docked tablet)
  const yk = await ev(() => window.game.pilot.yaw); await page.keyboard.down('a'); await ev(() => window.game.stepSim(1, 0.05)); await page.keyboard.up('a');
  ok(await ev((y) => window.game.pilot.yaw > y + 0.3, yk), 'keyboard steering works');
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('pilot OK');
