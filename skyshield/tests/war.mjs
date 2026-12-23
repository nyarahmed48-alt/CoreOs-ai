// Roads, faster emergency response with triage, auto utility/engineers, aviation, ground assault with air support.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5185', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5185')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); const errors = [];
page.on('pageerror', e => errors.push(e.message + '\n' + e.stack)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (f, a) => page.evaluate(f, a); const ok = (c, m) => { console.log(c ? '✓' : '✖', m); if (!c) errors.push('ASSERT ' + m); };
const shot = async (n) => { await ev(() => window.game.cams.snap()); await page.waitForTimeout(5000); await page.screenshot({ path: `${out}/war-${n}.png` }); };
try {
  await page.goto('http://localhost:5185/?city=metro&q=HIGH&autostart'); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 240000 });
  await ev(() => { window.V = window.game.camera.position.constructor; document.getElementById('hud').classList.add('collapsed'); });
  // roads
  const r0 = await ev(() => { const g = window.game; return { service: g.roads.edges.filter(e => e.service).length, engines: g.emergency.units.filter(u => u.kind === 'fire').length, aircraft: g.air.crafts.length, army: g.ground.units.length }; });
  ok(r0.service >= 3, `access roads to the power station, gas field and airbase (${r0.service})`); ok(r0.engines >= 12, `bigger fire fleet (${r0.engines} engines)`); ok(r0.aircraft >= 10 && r0.army >= 7, `airbase stocked: ${r0.aircraft} aircraft, ${r0.army} army vehicles`);
  // fires across the city: triage + aviation + curbside parking
  const r1 = await ev(() => { const g = window.game; g.settings.npc = 'DISABLED'; g.defense.ciwsAuto = false;
    const bs = [...g.city.buildings].filter(b => b.state === 0 && b.def.h > 25).sort(() => 0.5 - Math.random()).slice(0, 14);
    for (const b of bs) { b.hp = 1e6; g.city.ignite(new window.V(b.def.x, 10, b.def.z), 6, 1); }
    const f = g.infra.byKind('gasfield')[0]; g.infra.blast(f.tanks[0].pos, 30, 900); g.stepSim(1);
    window.__f0 = g.fx.fires.length; window.__b = bs; g.stepSim(70, 0.1);
    const inc = g.emergency.incidents.filter(i => !i.done && i.type === 'fire'); const att = inc.filter(i => i.units.length).length;
    const engines = g.emergency.units.filter(u => (u.kind === 'fire' || u.kind === 'ladder') && u.state === 'onscene');
    const offRoad = engines.filter(u => { const { edge, dist } = g.roads.nearestEdge(u.pos.x, u.pos.z); return dist > edge.width / 2 + 3 && !g.infra.list.some(f => u.pos.distanceTo(f.pos) < Math.max(f.w, f.d)); }).length;
    return { fires0: window.__f0, attended: att, total: inc.length, offRoad, onscene: engines.length, helos: g.air.count('firehelo')[0], drops: g.air.stats.drops }; });
  ok(r1.attended >= Math.min(r1.total, 10), `triage: ${r1.attended}/${r1.total} fires have crews (no camping on one fire)`);
  ok(r1.offRoad === 0, `fire crews park at the kerb, not inside blocks (${r1.onscene} on scene, ${r1.offRoad} off-road)`);
  ok(r1.helos >= 1, `fire helicopters launched (${r1.helos} airborne)`);
  await ev(() => { const g = window.game; const h = g.air.crafts.find(c => c.kind === 'firehelo' && c.state === 'busy'); if (h) { g.cams.set('free'); g.camera.position.copy(h.pos).add(new window.V(70, 25, 70)); g.cams.yaw = Math.atan2(-70, -70); g.cams.pitch = -0.2; } });
  await shot('firehelo');
  const r2 = await ev(() => { const g = window.game; g.stepSim(120, 0.1); return { drops: g.air.stats.drops, left: g.fx.fires.length, f0: window.__f0 }; });
  ok(r2.drops >= 2, `aerial water / retardant drops: ${r2.drops}`); ok(r2.left < r2.f0, `fires being beaten back (${r2.f0} → ${r2.left})`);
  // auto utility & engineers
  const r3 = await ev(() => { const g = window.game; for (const i of g.emergency.incidents) if (i.type === 'repair' || i.type === 'engineer') i.done = true; const s = g.infra.byKind('substation')[1]; s.hp = s.maxHp * 0.4; const w = g.infra.byKind('water')[0]; w.hp = w.maxHp * 0.8; g.stepSim(3, 0.1);
    const eng = g.emergency.incidents.find(i => !i.done && i.type === 'engineer' && i.facility === s); const rep = g.emergency.incidents.find(i => !i.done && i.type === 'repair' && i.facility === w);
    g.stepSim(150, 0.1); return { eng: !!eng, rep: !!rep, sHp: Math.round(s.hp / s.maxHp * 100), wHp: Math.round(w.hp / w.maxHp * 100) }; });
  ok(r3.eng && r3.rep, 'engineer convoy and utility crew auto-deployed to damaged infrastructure'); ok(r3.sHp >= 90 && r3.wHp >= 90, `infrastructure repaired (substation ${r3.sHp}%, water ${r3.wHp}%)`);
  // medevac
  const r4 = await ev(() => { const g = window.game; const ems = g.settings.fleet.ems; g.emergency.setFleet('ems', 0, false); g.emergency.add('casualty', new window.V(-500, 0, 450), { casualties: 7, label: 'test casualties' }); g.stepSim(1); window.__ems = ems; g.stepSim(120, 0.1); g.emergency.setFleet('ems', window.__ems, false); return { air: g.air.stats.airlifted, ground: g.emergency.stats.transported }; });
  ok(r4.air > 0, `air ambulances airlifted ${r4.air} patients (total transported ${r4.ground})`);
  // ground assault + air support
  const r5 = await ev(() => { const g = window.game; g.settings.npc = 'ENABLED'; g.defense.ciwsAuto = true; for (const f of g.fx.fires) f.intensity = 0.01; g.stepSim(2);
    window.__klog = []; const od = g.ground.damage.bind(g.ground); g.ground.damage = (u, d) => { const was = u.alive; od(u, d); if (was && !u.alive) window.__klog.push(`t=${g.time.toFixed(0)} ${u.label} ← ${new Error().stack.split('\n').slice(2, 4).map(x => x.trim().slice(3, 40)).join(' < ')}`); };
    g.ground.spawnColumn(8); g.waves.spawnManual('attackheli', 2); g.waves.spawnManual('strikejet', 1);
    const en = g.ground.units.filter(u => u.side === 'enemy' && u.alive); const d0 = Math.min(...en.map(u => Math.hypot(u.pos.x, u.pos.z))); g.stepSim(40, 0.1); const d1 = Math.min(...en.filter(u => u.alive).map(u => Math.hypot(u.pos.x, u.pos.z)));
    return { d0: Math.round(d0), d1: Math.round(d1), onHighway: en.filter(u => u.alive).every(u => { const { edge, dist } = g.roads.nearestEdge(u.pos.x, u.pos.z); return dist < edge.width / 2 + 4; }) }; });
  console.log(await ev(() => window.__klog.join('\n')));
  ok(r5.d1 < r5.d0 - 200, `enemy column advancing on the city (${r5.d0} m → ${r5.d1} m from centre)`); ok(r5.onHighway, 'enemy column stays on the roads');
  await ev(() => { const g = window.game; const e = g.ground.units.find(u => u.side === 'enemy' && u.alive) ?? g.ground.units.find(u => u.side === 'enemy'); g.cams.set('orbit'); g.cams.target.copy(e.pos); g.cams.dist = 260; g.cams.pitch = 0.45; });
  await shot('column');
  const r6 = await ev(() => { const g = window.game; let rockets = 0; const o = g.threats.launchFrom.bind(g.threats); g.threats.launchFrom = (...a) => { rockets++; return o(...a); }; g.stepSim(160, 0.1); g.threats.launchFrom = o;
    return { killed: g.ground.stats.enemyDestroyed, lost: g.ground.stats.friendLost, rockets, gunships: g.air.crafts.filter(c => c.kind === 'gunship' && c.job === 'attack').length, fk: g.air.stats.kills, heliAlive: g.threats.active.filter(t => t.kind === 'attackheli').length }; });
  ok(r6.killed >= 2, `army, gunships and defences destroyed ${r6.killed} enemy vehicles (lost ${r6.lost})`); ok(r6.rockets >= 1, `rocket artillery fired ${r6.rockets} salvo rockets`);
  ok(r6.heliAlive < 2, `enemy attack helicopters engaged (${2 - r6.heliAlive} down; fighter kills ${r6.fk})`);
  await ev(() => { const g = window.game; const gs = g.air.crafts.find(c => c.kind === 'gunship' && c.state === 'busy') ?? g.air.crafts.find(c => c.kind === 'gunship'); g.cams.set('orbit'); g.cams.target.copy(gs.pos).setY(0); g.cams.dist = 350; g.cams.pitch = 0.4; });
  await shot('battle');
  await ev(() => { const g = window.game; g.cams.set('orbit'); g.cams.target.copy(g.city.airbase).add(new window.V(0, 0, 150)); g.cams.dist = 650; g.cams.pitch = 0.5; }); await shot('airbase');
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].slice(0, 12).join('\n')); process.exit(1); } console.log('war OK');
