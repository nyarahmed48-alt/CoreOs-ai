// Scripted cinematic screenshots: sets up specific scenes with stepSim, renders a few frames, captures.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const city = process.argv[2] || 'metro'; const q = process.argv[3] || 'HIGH'; const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5197', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5197')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); const errors = [];
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg); const settle = async (ms = 5000) => { await page.evaluate(() => window.game.cams.snap()); await page.waitForTimeout(ms); };
const shot = async (n) => { await page.screenshot({ path: `${out}/${city}-${n}.png` }); console.log('shot', n); };
try {
  await page.goto(`http://localhost:5197/?city=${city}&q=${q}&autostart`); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 240000 });
  await ev(() => { document.getElementById('hud').classList.add('collapsed'); const g = window.game; g.settings.pip = false; });
  // 1. close-up of a loitering munition swarm over the city
  await ev(() => { const g = window.game; g.settings.npc = 'DISABLED'; g.defense.ciwsAuto = false; g.waves.spawnManual('loiter', 6); g.stepSim(14); g.cams.set('chase'); g.cams.dist = 300; });
  await settle(7000); await shot('c1-chase-loiter');
  // 2. interception: enable defence, watch from the defence camera
  await ev(() => { const g = window.game; g.settings.npc = 'ENABLED'; g.defense.ciwsAuto = true; g.waves.spawnManual('cruise', 3); g.stepSim(40); const b = g.defense.batteries.findIndex(b => b.kind === 'mrsam'); g.cams.set('battery', b); });
  await settle(6000); await shot('c2-battery');
  // 3. ballistic strike on the tallest tower: impact, collapse in progress
  await ev(() => { const g = window.game; g.settings.npc = 'DISABLED'; g.defense.ciwsAuto = false; const b = [...g.city.buildings].sort((a, b) => b.def.h - a.def.h)[0]; window.__b = b;
    g.threats.spawn('ballistic', { kind: 'building', pos: new g.camera.position.constructor(b.def.x, b.def.h * 0.6, b.def.z), id: b.def.id, label: 'Tower' }, 1.0); g.stepSim(56); });
  await ev(() => { const g = window.game; const b = window.__b; const t = g.threats.active.find(t => t.kind === 'ballistic'); if (t) g.stepSim(Math.max(0, g.threats.timeToImpact(t) - 0.05), 0.02); g.stepSim(0.4, 0.05); g.cams.eventCam(new g.camera.position.constructor(b.def.x, b.def.h * 0.4, b.def.z)); });
  await settle(6000); await shot('c3-impact');
  await ev(() => { window.game.stepSim(4, 0.05); }); await settle(5000); await shot('c4-collapse');
  // 4. gas field BLEVE
  await ev(() => { const g = window.game; const f = g.infra.byKind('gasfield')[0]; const t = f.tanks[0]; g.waves.spawnManual('supersonic', 1, { kind: 'facility', pos: t.pos.clone(), id: f.id, label: f.name }); g.stepSim(36); const th = g.threats.active.find(t => t.kind === 'supersonic'); if (th) g.stepSim(g.threats.timeToImpact(th) + 0.3, 0.02); g.stepSim(0.6, 0.05); g.cams.set('facility', g.infra.list.indexOf(f)); });
  await settle(6000); await shot('c5-bleve');
  // 5. street level after the strikes, fire crews working
  await ev(() => { const g = window.game; g.stepSim(60); const f = g.fx.fires.sort((a, b) => b.radius - a.radius).find(f => !f.gas); if (f) { g.cams.set('free'); g.camera.position.set(f.pos.x - 75, 16, f.pos.z - 45); g.cams.yaw = Math.atan2(f.pos.x - g.camera.position.x, f.pos.z - g.camera.position.z); g.cams.pitch = 0.05; } });
  await settle(6000); await shot('c6-street-fire');
  // 6. night blackout with fires
  await ev(() => { const g = window.game; g.sky.setTime(22.4); for (const s of g.infra.byKind('substation').slice(0, 3)) s.tripped = 120; g.stepSim(3); g.cams.set('orbit'); g.cams.dist = 1400; g.cams.pitch = 0.5; });
  await settle(7000); await shot('c7-night-blackout');
  // 7. DOT closure CCTV
  await ev(() => { const g = window.game; g.sky.setTime(14); const e = g.roads.edges.find(e => e.highway && !g.roads.nodes[e.a].offmap && !g.roads.nodes[e.b].offmap); g.emergency.requestClose(e, true); g.stepSim(90); g.cams.set('dot'); });
  await settle(6000); await shot('c8-dot-cctv');
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('ok');
