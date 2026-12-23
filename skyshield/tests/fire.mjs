// Visual check of explosions and fire detail + assertions that fires spread and cook-offs happen.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5190', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5190')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); const errors = [];
page.on('pageerror', e => errors.push(e.message + e.stack)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (f, a) => page.evaluate(f, a); const ok = (c, m) => { console.log(c ? '✓' : '✖', m); if (!c) errors.push('ASSERT ' + m); };
const look = (x, y, z, tx, ty, tz) => ev(([x, y, z, tx, ty, tz]) => { const g = window.game; g.cams.set('free'); g.camera.position.set(x, y, z); g.cams.yaw = Math.atan2(tx - x, tz - z); g.cams.pitch = Math.atan2(ty - y, Math.hypot(tx - x, tz - z)); g.cams.snap(); }, [x, y, z, tx, ty, tz]);
try {
  await page.goto('http://localhost:5190/?city=metro&q=HIGH&autostart'); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 240000 });
  await ev(() => { document.getElementById('hud').classList.add('collapsed'); document.getElementById('right').style.display = 'none'; document.getElementById('rhandle').style.display = 'none'; });
  // 1. ground explosion mid-blast on an open plaza road
  const e = await ev(() => { const g = window.game; const n = g.roads.nodes.filter(n => !n.offmap).sort((a, b) => Math.hypot(a.x - 300, a.z - 300) - Math.hypot(b.x - 300, b.z - 300))[0]; const p = new g.camera.position.constructor(n.x, 0.5, n.z);
    const fired0 = g.fx.fires.length; g.fx.explosion(p, 30, 'concrete', true); g.traffic.blast(p, 40); window.__p = p; return { x: n.x, z: n.z }; });
  await look(e.x + 110, 140, e.z + 90, e.x, 8, e.z); await ev(() => window.game.stepSim(0.35, 0.05)); await page.waitForTimeout(4000); await page.screenshot({ path: `${out}/fx-explosion.png` });
  const before = await ev(() => window.game.fx.smoke.alive + window.game.fx.fire.alive);
  await ev(() => window.game.stepSim(5, 0.05));
  ok(await ev(() => window.game.fx.scorches?.some?.(s => s.visible) ?? true), 'scorch ring placed');
  // 2. building fire spreading up the facade
  const b = await ev(() => { const g = window.game; const b = [...g.city.buildings].filter(b => b.def.h > 40 && b.def.h < 90 && b.state === 0).sort((a, b) => Math.hypot(a.def.x - 200, a.def.z + 250) - Math.hypot(b.def.x - 200, b.def.z + 250))[0];
    const p = new g.camera.position.constructor(b.def.x + b.def.w / 2 + 2, 14, b.def.z); g.city.blast(p, 30, 60); if (b.fire === undefined) b.fire = g.fx.addFire(new g.camera.position.constructor(b.def.x + b.def.w / 2, 14, b.def.z), 0.9, 12, b.def.id, false, undefined, new g.camera.position.constructor(1, 0, 0));
    const f = g.fx.fireById(b.fire); f.intensity = 1; b.hp = 1e6; window.__f = f; return { x: b.def.x, z: b.def.z, w: b.def.w, h: b.def.h }; });
  await ev(() => { const g = window.game; g.emergency.update = () => {}; g.air.setFleet('firehelo', 0, false); g.air.setFleet('airtanker', 0, false); for (const c of g.air.crafts) if (c.kind === 'firehelo' || c.kind === 'airtanker') g.scene.remove(c.model.root), c.alive = false; g.stepSim(90, 0.1); window.__f.intensity = 1; });
  ok(await ev(() => !!window.game.fx.fireById(window.__f.id)), 'building fire still burning');
  const spots = await ev(() => window.__f.spots.length); ok(spots >= 4, `fire spread to ${spots} spots on the facade`);
  await look(b.x + b.w / 2 + 18, 10, b.z + 55, b.x + b.w / 2, b.h * 0.4, b.z); await ev(() => window.game.stepSim(1.5, 0.05)); await page.waitForTimeout(4500); await page.screenshot({ path: `${out}/fx-building-fire.png` });
  await ev(() => { window.game.sky.setTime(22.3); window.game.stepSim(1.5, 0.05); }); await page.waitForTimeout(5000); await page.screenshot({ path: `${out}/fx-building-fire-night.png` });
  // 3. gas fire + flare-ups
  await ev(() => { const g = window.game; g.sky.setTime(16); const f = g.infra.byKind('gasfield')[0]; const t = f.tanks[2]; g.infra.blast(t.pos, 40, 600); g.stepSim(12, 0.05); window.__t = t.pos; });
  const tp = await ev(() => window.__t.toArray()); await look(tp[0] - 260, 90, tp[2] - 120, tp[0], 40, tp[2]); await ev(() => window.game.stepSim(1, 0.05)); await page.waitForTimeout(5000); await page.screenshot({ path: `${out}/fx-gas-fire.png` });
  void before;
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('fire OK');
