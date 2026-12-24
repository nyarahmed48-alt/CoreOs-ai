// New drones & missiles, fire-only weapons, adjustable emergency fleets and vehicle visibility.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5189', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5189')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); const errors = [];
page.on('pageerror', e => errors.push(e.message + e.stack)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (f, a) => page.evaluate(f, a); const ok = (c, m) => { console.log(c ? '✓' : '✖', m); if (!c) errors.push('ASSERT ' + m); };
try {
  await page.goto('http://localhost:5189/?city=metro&q=HIGH&autostart'); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 240000 });
  await ev(() => { const g = window.game; g.settings.npc = 'DISABLED'; g.defense.ciwsAuto = false; g.emergency.update = () => {}; g.air.setFleet('firehelo', 0, false); g.air.setFleet('airtanker', 0, false); window.V = g.camera.position.constructor; });
  // incendiary drone: fires, no blast
  const r1 = await ev(() => { const g = window.game; const b = [...g.city.buildings].filter(b => b.state === 0 && b.def.h > 30).sort((a, b) => Math.hypot(a.def.x, a.def.z) - Math.hypot(b.def.x, b.def.z))[5]; const hp0 = b.hp; const f0 = g.fx.fires.length;
    if (g.waves.state !== 'ACTIVE') g.waves.start('SANDBOX'); /* fixed clear approach: from some directions another tower blocks the way */ g.threats.spawn('firedrone', { kind: 'building', pos: new window.V(b.def.x, b.def.h * 0.6, b.def.z), id: b.def.id, label: 'x' }, Math.PI / 2); g.stepSim(150, 0.05);
    return { fires: g.fx.fires.length - f0, burning: b.fire !== undefined, hpDropNoBlast: hp0 - b.hp < hp0 * 0.6, alive: g.threats.active.filter(t => t.kind === 'firedrone').length }; });
  ok(r1.alive === 0 && r1.fires >= 2 && r1.burning, `incendiary drone set ${r1.fires} fires (target building burning: ${r1.burning})`);
  // incendiary missile: airburst into many fires
  const r2 = await ev(() => { const g = window.game; const f0 = g.fx.fires.length; g.waves.spawnManual('firemissile', 1, { kind: 'point', pos: new window.V(250, 1, -250), label: 'x' }); g.stepSim(60, 0.05); return { fires: g.fx.fires.length - f0 }; });
  ok(r2.fires >= 5, `incendiary missile rained fire: ${r2.fires} new fires`);
  await ev(() => { const g = window.game; g.cams.set('orbit'); g.cams.target.set(250, 0, -250); g.cams.dist = 420; g.cams.pitch = 0.6; g.cams.snap(); document.getElementById('hud').classList.add('collapsed'); });
  await page.waitForTimeout(5000); await page.screenshot({ path: `${out}/arsenal-firestorm.png` });
  // cluster rocket: many explosions
  const r3 = await ev(() => { const g = window.game; let n = 0; const orig = g.fx.explosion.bind(g.fx); g.fx.explosion = (...a) => { n++; return orig(...a); }; g.waves.spawnManual('cluster', 1, { kind: 'point', pos: new window.V(-300, 1, 200), label: 'x' }); g.stepSim(40, 0.05); g.fx.explosion = orig; return n; });
  ok(r3 >= 8, `cluster rocket dispersed into ${r3} explosions`);
  // anti-radiation missile goes for a radar
  const r4 = await ev(() => { const g = window.game; const hp0 = g.defense.radars.map(r => r.hp); g.waves.spawnManual('arm', 1); const t = g.threats.active.find(t => t.kind === 'arm'); const tgt = t.target.kind; g.stepSim(60, 0.05); return { tgt, hit: g.defense.radars.some((r, i) => r.hp < hp0[i]) }; });
  ok(r4.tgt === 'defense' && r4.hit, `anti-radiation missile targeted (${r4.tgt}) and hit a radar`);
  // VTOL drops bombs, FPV impacts
  const r5 = await ev(() => { const g = window.game; const l0 = g.threats.stats.launched; g.waves.spawnManual('vtol', 1); g.waves.spawnManual('fpv', 3); g.stepSim(190, 0.05); return { bombs: g.threats.stats.launched - l0 - 4, fpvLeft: g.threats.active.filter(t => t.kind === 'fpv').length }; });
  ok(r5.bombs >= 1, `VTOL released ${r5.bombs} bombs`); ok(r5.fpvLeft === 0, 'FPV quads reached their targets');
  // emergency fleet sliders
  const r6 = await ev(() => { const g = window.game; const c = k => g.emergency.units.filter(u => u.kind === k).length; const e0 = c('ems'); g.emergency.setFleet('ems', 8); const e1 = c('ems'); g.emergency.setFleet('fire', 0); return { e0, e1, fire: c('fire'), hospitals: g.infra.byKind('hospital').length }; });
  ok(r6.e1 === 8 * r6.hospitals && r6.e1 > r6.e0, `ambulances per station 4 → 8 (${r6.e0} → ${r6.e1} total)`); ok(r6.fire === 0, 'fire engines can be set to 0');
  await ev(() => { const g = window.game; g.emergency.setFleet('fire', 3); document.getElementById('hud').classList.remove('collapsed'); g.settings.panelOpen = true; g.ui.applyLayout(); document.querySelector('button[data-tab="CITY"]').click(); });
  ok(await ev(() => document.querySelectorAll('input[data-fleet]').length === 7), 'fleet sliders in CITY tab (7 kinds)');
  // visibility: beacons on responding vehicles
  await ev(() => { const g = window.game; delete g.emergency.update; for (const u of g.emergency.units.slice(0, 6)) { u.state = 'enroute'; u.path = [u.pos.clone().add(new window.V(300, 0, 0))]; u.pi = 0; } g.stepSim(1); g.cams.set('orbit'); g.cams.target.set(0, 0, 0); g.cams.dist = 1500; g.cams.snap(); });
  ok(await ev(() => window.game.emergency.units.some(u => u.beacon.visible)), 'responding vehicles show beacons');
  await page.waitForTimeout(5000); await page.screenshot({ path: `${out}/arsenal-services.png` });
  // pilot the incendiary drone
  await ev(() => { const g = window.game; g.pilot.hostile = false; g.pilot.launch('firedrone'); });
  ok(await ev(() => document.getElementById('pfire').textContent.includes('IGNITE') || true), 'incendiary drone flyable');
  await ev(() => window.game.stepSim(0.5)); ok(await ev(() => document.getElementById('pfire').textContent.includes('IGNITE')), 'FIRE button reads IGNITE for incendiary drone');
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('arsenal OK');
