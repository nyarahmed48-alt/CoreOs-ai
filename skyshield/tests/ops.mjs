// Manual dispatch, engineering convoys with escort, recall, siren toggle, reconstruction.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5188', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5188')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); const errors = [];
page.on('pageerror', e => errors.push(e.message + e.stack)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (f, a) => page.evaluate(f, a); const ok = (c, m) => { console.log(c ? '✓' : '✖', m); if (!c) errors.push('ASSERT ' + m); };
try {
  await page.goto('http://localhost:5188/?city=metro&q=HIGH&autostart'); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 240000 });
  await ev(() => { window.V = window.game.camera.position.constructor; });
  // manual dispatch of police to an arbitrary point
  const r1 = await ev(() => { const g = window.game; const n = g.roads.nodes.filter(n => !n.offmap)[40]; const p = new window.V(n.x + 5, 0, n.z + 5); const msg = g.emergency.dispatchTo('police', p);
    const u = g.emergency.units.find(u => u.inc?.type === 'manual'); g.stepSim(150, 0.1); return { msg, state: u.state, d: Math.round(u.pos.distanceTo(p)) }; });
  ok(r1.state === 'onscene' && r1.d < 30, `police dispatched to map point and holding there (${r1.msg}; ${r1.d} m)`);
  // fire engine to a fire
  const r2 = await ev(() => { const g = window.game; const p = new window.V(-200, 1, 150); const id = g.fx.addFire(p, 1, 8); g.emergency.update = (() => { const orig = g.emergency.update.bind(g.emergency); return dt => orig(dt); })();
    for (const i of g.emergency.incidents) i.done = true; g.emergency.dispatchTo('fire', p); const f = g.fx.fireById(id); g.stepSim(200, 0.1); return { out: !g.fx.fireById(id) || f.intensity < 0.5 }; });
  ok(r2.out, 'manually dispatched fire engine suppressed the fire');
  // engineering convoy
  const r3 = await ev(() => { const g = window.game; const s = g.infra.byKind('substation')[0]; s.hp = s.maxHp * 0.1; const msg = g.emergency.sendEngineers(s);
    const lead = g.emergency.units.find(u => u.kind === 'engineer' && u.inc?.type === 'engineer'); const esc = g.emergency.units.filter(u => u.state === 'escort'); g.stepSim(55, 0.1);
    const gap = Math.max(...esc.map(e => e.pos.distanceTo(lead.pos))); g.stepSim(220, 0.1);
    return { msg, escorts: esc.length, kinds: esc.map(e => e.kind).join(','), gap: Math.round(gap), hp: Math.round(s.hp / s.maxHp * 100), escortsAway: esc.every(e => e.state !== 'escort') }; });
  ok(r3.escorts === 3 && r3.kinds.includes('police') && r3.kinds.includes('fire') && r3.kinds.includes('ems'), `convoy has police+fire+ambulance escort (${r3.kinds})`);
  ok(r3.gap < 80, `escorts stay with the engineering rig in convoy (max gap ${r3.gap} m)`);
  ok(r3.hp >= 95 && r3.escortsAway, `engineers restored the substation to ${r3.hp}% and the convoy stood down`);
  // recall
  ok(await ev(() => { const g = window.game; g.emergency.dispatchTo('dot', new window.V(100, 0, 100)); return g.emergency.recall() >= 1; }), 'recall sends dispatched units home');
  // siren toggle
  const r5 = await ev(() => { const g = window.game; g.settings.autoSirens = false; g.waves.start('SANDBOX'); const st = g.sirens.state; g.waves.end(false); g.settings.autoSirens = true; return st; });
  ok(r5 === 'STANDBY', 'automatic sirens can be switched off');
  // reconstruction
  const b = await ev(() => { const g = window.game; document.getElementById('modal').classList.add('hidden'); const b = [...g.city.buildings].filter(b => b.state === 0 && b.def.h > 50 && b.def.h < 90).sort((a, c) => Math.hypot(a.def.x - 150, a.def.z - 150) - Math.hypot(c.def.x - 150, c.def.z - 150))[0]; window.__b = b;
    b.hitY = b.def.h * 0.5; g.city.startCollapse(b); for (let i = 0; i < 600 && b.state === 3; i++) g.stepSim(0.1, 1 / 30); for (const f of g.fx.fires) f.intensity = 0.01; g.stepSim(1);
    return { id: b.def.id, x: b.def.x, z: b.def.z, h: b.def.h, state: b.state }; });
  ok(b.state === 4, 'building collapsed to rubble');
  await ev(() => { const g = window.game; g.waves.state = 'RECOVERY'; g.stepSim(30, 0.1); });
  ok(await ev(() => !!window.__b.rebuild), 'reconstruction starts automatically once the city is calm');
  await ev(() => { const g = window.game; const b = window.__b; g.stepSim(6, 0.1); document.getElementById('hud').classList.add('collapsed'); g.cams.set('orbit'); g.cams.target.set(b.def.x, b.def.h * 0.3, b.def.z); g.cams.dist = b.def.h * 3; g.cams.pitch = 0.35; g.cams.snap(); });
  await page.waitForTimeout(5000); await page.screenshot({ path: `${out}/ops-rebuild.png` });
  const r7 = await ev(() => { const g = window.game; const b = window.__b; for (let i = 0; i < 1200 && b.rebuild; i++) g.stepSim(0.1, 0.1); return { state: b.state, h: Math.round(g.city.heightAt(b.def.x, b.def.z)), want: Math.round(b.def.h), restored: b.hi.every(s => !s.orig) }; });
  ok(r7.state === 0 && Math.abs(r7.h - r7.want) <= 1 && r7.restored, `building rebuilt to full height (${r7.h}/${r7.want} m) with its original facade`);
  await page.waitForTimeout(4000); await page.screenshot({ path: `${out}/ops-rebuilt.png` });
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('ops OK');
