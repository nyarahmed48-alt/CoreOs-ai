// Smoke test: boots each requested city in headless Chromium, exercises the control panel and simulation, fails on any runtime error.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const city = process.argv[2] || 'metro'; const q = process.argv[3] || 'LOW'; const out = process.argv[4] || 'tests/shots';
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5199', '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('5199')) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message + '\n' + e.stack));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const origClick = page.click.bind(page); page.click = async (sel) => { await page.evaluate(() => document.querySelector('#modal:not(.hidden) button[data-act="closemodal"]')?.click()); return origClick(sel); };
const step = async (name, fn) => { const t = Date.now(); try { await fn(); console.log(`✓ ${name} (${Date.now() - t} ms)`); } catch (e) { errors.push(`${name}: ${e.message}`); console.log(`✖ ${name}: ${e.message}`); } };
const sim = (sec) => page.evaluate(async (s) => { const g = window.game; const until = g.time + s; const live = g.time + Math.min(s, 1.5); while (g.time < live) await new Promise(r => setTimeout(r, 50)); /* rendered live, then fast-forward the same simulation */ while (g.time < until) { g.stepSim(Math.min(2, Math.max(0.1, until - g.time))); await new Promise(r => setTimeout(r, 0)); } }, sec);
const closeModal = () => page.evaluate(() => document.querySelector('#modal:not(.hidden) button[data-act="closemodal"]')?.click());
const shot = (n) => page.screenshot({ path: `${out}/${city}-${n}.png` });

try {
  await step('boot', async () => { await page.goto(`http://localhost:5199/?city=${city}&q=${q}&autostart`); await page.waitForFunction(() => window.game && window.game.time > 0.5, null, { timeout: 180000 }); });
  await step('stats', async () => console.log(await page.evaluate(() => { const g = window.game; return `buildings=${g.city.buildings.length} edges=${g.roads.edges.length} facilities=${g.infra.list.length} batteries=${g.defense.batteries.length} cars=${g.traffic.cars.length} peds=${g.peds.peds.length} drawcalls=${g.renderer.info.render.calls} tris=${g.renderer.info.render.triangles}`; })));
  await shot('01-overview');
  await step('start wave (combined arms) @2x', async () => { await page.evaluate(() => { const g = window.game; g.waves.preset = 'COMBINED'; g.waves.start(); g.setScale(2); }); await sim(30); });
  await step('chase cam', async () => { await page.click('button[data-cam="chase"]'); await sim(4); await shot('02-chase'); });
  await step('manual NPC disabled + manual fire', async () => { await page.evaluate(() => { const g = window.game; g.settings.npc = 'DISABLED'; const t = g.threats.active.find(t => t.detected); if (t) { g.selected = t; console.log('manual:', g.defense.manualFire('auto', t)); } }); await sim(5); });
  await step('hybrid mode', async () => { await page.evaluate(() => { window.game.settings.npc = 'HYBRID'; }); await sim(10); });
  await step('battery cam', async () => { await page.click('button[data-cam="battery"]'); await sim(3); await shot('03-battery'); });
  await step('direct strikes on infrastructure', async () => { await page.evaluate(() => { const g = window.game; g.settings.npc = 'DISABLED'; g.defense.ciwsAuto = false;
      for (const f of [...g.infra.byKind('substation').slice(0, 2), g.infra.byKind('powerplant')[0], g.infra.byKind('gasfield')[0]]) for (let i = 0; i < 3; i++) g.waves.spawnManual('cruise', 1, { kind: 'facility', pos: (f.tanks.find(t => t.alive)?.pos ?? f.pos).clone(), id: f.id, label: f.name });
    }).catch(() => {}); await page.evaluate(() => { const g = window.game; const b = [...g.city.buildings].sort((a, b) => b.def.h - a.def.h)[0]; const T = g.targetAt(g.camera.position.clone().set(b.def.x, 0, b.def.z)); g.waves.spawnManual('ballistic', 1, T); }); await sim(75); });
  await step('orbit view of damage', async () => { await page.click('button[data-cam="orbit"]'); await sim(3); await shot('04-damage'); });
  await step('infra state', async () => console.log(await page.evaluate(() => { const g = window.game; return `grid=${g.infra.grid.toFixed(2)} gas=${g.infra.gasPressure.toFixed(2)} water=${g.infra.water.toFixed(2)} comms=${g.infra.comms.toFixed(2)} fires=${g.fx.fires.length} collapsed=${g.city.buildings.filter(b => b.state >= 3).length} incidents=${g.emergency.activeIncidents.length} closures=${g.emergency.closures.size} impacts=${g.threats.stats.impacts} intercepts=${g.threats.stats.intercepted}`; })));
  await step('DOT manual highway closure', async () => { await page.evaluate(() => { const g = window.game; const e = g.roads.edges.find(e => e.highway && !g.roads.nodes[e.a].offmap && !g.roads.nodes[e.b].offmap && !g.emergency.closures.has(e.id)); g.emergency.requestClose(e, true); window.__edge = e.id; }); await sim(60); console.log(await page.evaluate(() => `closed=${window.game.roads.edges[window.__edge].closedDOT} rerouted=${Math.round(window.game.traffic.stats.rerouted)}`)); });
  await step('dot cam', async () => { await page.click('button[data-cam="dot"]'); await sim(3); await shot('05-dotcam'); });
  await step('blackout + night', async () => { await page.evaluate(() => { const g = window.game; g.settings.npc = 'ENABLED'; document.querySelector('button[data-tab="CITY"]').click(); document.querySelector('button[data-act="blackout"]').click(); g.sky.setTime(22.5); }); await sim(4); await page.click('button[data-cam="orbit"]'); await sim(3); await shot('06-blackout-night'); });
  await step('end wave + report', async () => { await page.evaluate(() => { document.querySelector('button[data-tab="WAVE"]').click(); document.querySelector('button[data-act="end"]').click(); }); await sim(2); await shot('07-report'); console.log(await page.evaluate(() => JSON.stringify(window.game.lastReport))); await page.evaluate(() => document.querySelector('button[data-act="closemodal"]')?.click()); });
  await step('recovery', async () => { await sim(40); console.log(await page.evaluate(() => { const g = window.game; return `recovery: blocked=${g.roads.edges.filter(e => e.blocked > 0).length} closures=${g.emergency.closures.size} grid=${g.infra.grid.toFixed(2)} utility=${g.emergency.unitsBusy('utility')}`; })); });
  await step('weather storm + all tabs', async () => { await page.evaluate(() => { const g = window.game; g.sky.setWeather('STORM'); for (const t of ['WAVE', 'ATTACK', 'DEFENCE', 'CITY', 'DOT', 'ENV', 'SYSTEM']) document.querySelector(`button[data-tab="${t}"]`).click(); }); await sim(3); });
  await step('every camera', async () => { for (const c of ['orbit', 'chase', 'street', 'battery', 'dot', 'facility', 'free']) { await page.click(`button[data-cam="${c}"]`); await sim(1); } await shot('08-free'); });
  await step('save/load', async () => { await page.evaluate(() => { window.game.save(); window.game.load(true); }); });
  console.log('fps (swiftshader):', await page.evaluate(() => window.game.fps.toFixed(1)));
} finally {
  await browser.close(); server.kill();
}
if (errors.length) { console.log('\nERRORS:\n' + [...new Set(errors)].slice(0, 30).join('\n')); process.exit(1); }
console.log('\nNo runtime errors.');
