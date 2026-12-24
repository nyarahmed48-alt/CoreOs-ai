// Player-steered missiles on an emulated tablet: hangar, steering, airburst fire, direct hit, take over in flight, brightness slider.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium, devices } = require('playwright');
mkdirSync('tests/shots', { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5180', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5180')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ ...devices['Galaxy Tab S4 landscape'], deviceScaleFactor: 1 })).newPage(); const errors = [];
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (f, a) => page.evaluate(f, a); const ok = (c, m) => { console.log(c ? '✓' : '✖', m); if (!c) errors.push('ASSERT ' + m); };
const step = (s) => ev(s => window.game.stepSim(s, 0.05), s);
try {
  await page.goto('http://localhost:5180/?city=metro&q=LOW&autostart'); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 120000 });
  await ev(() => { const g = window.game; g.pilot.hostile = false; g.settings.npc = 'DISABLED'; g.settings.dynamicRes = false; for (const k of ['firehelo', 'airtanker']) g.air.setFleet(k, 0, false); g.emergency.update = () => {}; g.setScale(0.25); });
  await page.tap('#flybtn'); ok(await ev(() => document.querySelectorAll('#modal [data-hangar]').length) === 14, 'hangar offers 8 drones + 6 missiles');
  await page.screenshot({ path: 'tests/shots/missile-hangar.png' });
  await page.tap('#modal [data-hangar="firemissile"]');
  ok(await ev(() => window.game.pilot.active && window.game.pilot.th.kind === 'firemissile'), 'fire missile under player control');
  // steer with the on-screen stick
  const y0 = await ev(() => window.game.pilot.yaw); const b = await page.locator('#stick').boundingBox(); const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + b.width * 0.45, cy, { steps: 3 }); await step(1.5); await page.mouse.up();
  ok(Math.abs(await ev(() => window.game.pilot.yaw) - y0) > 0.5, 'touch stick turns the missile');
  ok((await ev(() => { window.game.pilot.pitch = -0.4; window.game.stepSim(0.5, 0.05); return window.game.pilot.pitch; })) < -0.39, 'missile holds its dive angle');
  // aim at downtown and rain fire on the crosshair
  await ev(() => { const g = window.game, p = g.pilot; p.th.pos.set(-700, 420, 0); p.yaw = Math.PI / 2; p.pitch = -0.3; g.cams.snap(); }); await page.waitForTimeout(1500); await page.screenshot({ path: 'tests/shots/missile-steer.png' });
  ok((await page.textContent('#pfire')).includes('RAIN FIRE'), 'fire button reads RAIN FIRE');
  const f0 = await ev(() => window.game.fx.fires.length); const col0 = await ev(() => window.game.city.buildings.filter(b => b.state >= 3).length);
  await page.tap('#pfire'); await step(7); const f1 = await ev(() => window.game.fx.fires.length);
  ok(f1 >= f0 + 5, `burning thermite started ${f1 - f0} fires`); ok(await ev(() => window.game.city.buildings.filter(b => b.state >= 3).length) === col0, 'fire only: no buildings blown down');
  // cruise missile flown straight into a tower
  const hit = await ev(() => { const g = window.game; g.pilot.th = undefined; const t = [...g.city.buildings].filter(b => b.state === 0).sort((a, b) => b.def.h - a.def.h)[0]; const hp = t.hp; const n = g.threats.stats.impacts; g.pilot.launch('cruise'); const p = g.pilot; g.stepSim(0.6, 0.05); p.th.pos.set(t.def.x - t.def.w / 2 - 60, t.def.h - 15, t.def.z); p.th.prev.copy(p.th.pos); p.yaw = Math.PI / 2; p.pitch = 0; g.stepSim(1.5, 0.05); return { dmg: hp - t.hp, n: g.threats.stats.impacts - n, alive: p.th?.alive }; });
  ok(hit.n === 1 && hit.dmg > 50 && !hit.alive, `cruise missile hit the tower it was flown into (damage ${Math.round(hit.dmg)})`);
  // fastest missile must not tunnel through a building at low frame rate
  ok(await ev(() => { const g = window.game; g.pilot.th = undefined; const t = [...g.city.buildings].filter(b => b.state === 0 && b.def.h > 60)[0]; const n = g.threats.stats.impacts; g.pilot.launch('hypersonic'); const p = g.pilot; g.stepSim(0.6, 0.05); p.speed = 600; p.th.pos.set(t.def.x - t.def.w / 2 - 25, t.def.h - 10, t.def.z); p.yaw = Math.PI / 2; g.stepSim(0.3, 0.1); return g.threats.stats.impacts > n; }), 'hypersonic missile does not skip through buildings');
  // every steerable type launches, flies and releases cleanly
  for (const k of ['cluster', 'supersonic', 'ballistic', 'hypersonic', 'firemissile', 'cruise']) ok(await ev(k => { const g = window.game; g.pilot.th = undefined; g.pilot.launch(k); const a = g.pilot.th.pos.clone(); g.stepSim(1, 0.05); const m = g.pilot.th?.pos.distanceTo(a) > 50; g.pilot.exit(); g.stepSim(1, 0.05); return m && !g.pilot.active; }, k), `${k} flies and releases`);
  ok(await ev(() => { const g = window.game; const t = g.threats.spawn('cruise', { kind: 'point', pos: new g.camera.position.constructor(0, 1, 0), label: 'x' }, 0); g.stepSim(1, 0.05); return g.pilot.take(t) && g.pilot.missile; }), 'take over a missile already in flight'); await ev(() => window.game.pilot.exit());
  // brightness slider
  await ev(() => { document.querySelector('#modal').classList.add('hidden'); window.game.ui.setPanel(true); document.querySelector('[data-tab="ENV"]').click(); const b = document.getElementById('bri'); b.value = '0.5'; b.dispatchEvent(new Event('input', { bubbles: true })); window.game.sky.update(0.05); window.__e = window.game.renderer.toneMappingExposure; window.game.settings.brightness = 1; window.game.sky.update(0.05); });
  ok(await ev(() => window.__e < window.game.renderer.toneMappingExposure * 0.55), 'brightness slider dims the picture');
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('missile OK');
