// Progressive-collapse test: strike a tower mid-height, verify staged failure and a settled heap, capture a sequence.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const out = 'tests/shots'; mkdirSync(out, { recursive: true });
const PORT = process.env.PORT || '5191';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', PORT, '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes(PORT)) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); const errors = [];
page.on('pageerror', e => errors.push(e.message + e.stack)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (f, a) => page.evaluate(f, a); const ok = (c, m) => { console.log(c ? '✓' : '✖', m); if (!c) errors.push('ASSERT ' + m); };
try {
  await page.goto('http://localhost:' + PORT + '/?city=metro&q=' + (process.argv[2] || 'HIGH') + '&autostart'); await page.waitForFunction(() => window.game && window.game.time > 0.3, null, { timeout: 240000 });
  const info = await ev(() => { const g = window.game; g.setScale(0); /* only stepSim advances time, so checkpoints are exact under load */ document.getElementById('hud').classList.add('collapsed'); document.getElementById('right').style.display = 'none';
    const b = [...g.city.buildings].filter(b => b.def.h > 120 && b.def.h < 220).sort((a, b) => b.def.h - a.def.h)[0]; window.__b = b;
    b.hitY = b.def.h * 0.55; g.city.startCollapse(b);
    g.cams.set('orbit'); g.cams.target.set(b.def.x, b.def.h * 0.35, b.def.z); g.cams.dist = b.def.h * 2.1; g.cams.pitch = 0.42; g.cams.yaw = 0.9; g.cams.snap(); return { h: Math.round(b.def.h), chunks: b.collapse.chunks.length }; });
  ok(info.chunks >= 8, `tower ${info.h} m fractured into ${info.chunks} chunks`);
  const lowStatic0 = await ev(() => window.__b.collapse.chunks.filter(c => c.layer === 0 && c.state === 0).length);
  for (const [t, name] of [[0.8, 'a-fail'], [2.5, 'b-lean'], [5, 'c-pancake'], [9, 'd-falling']]) {
    await ev((t) => { const g = window.game; const c = window.__b.collapse; if (c) g.stepSim(t - c.t, 1 / 30); }, t);
    if (name === 'c-pancake' || name === 'd-falling') console.log(name, await ev(() => { const c = window.__b.collapse; return c && !c.done ? 'layers left standing: ' + (c.next + 1) : 'settled'; }));
    if (name === 'b-lean') ok(await ev(() => window.__b.collapse.chunks.some(c => c.layer === 0 && !c.stump && c.state === 0) && window.__b.collapse.chunks.some(c => c.state === 1)), 'lower storeys still standing while the top falls (progressive, not instant)');
    await page.waitForTimeout(4500); await page.screenshot({ path: `${out}/collapse-${name}.png` });
  }
  void lowStatic0;
  await ev(() => { const g = window.game; for (let i = 0; i < 400 && window.__b.state === 3; i++) g.stepSim(0.1, 1 / 30); });
  ok(await ev(() => window.__b.state === 4), 'heap settles and the collapse finishes');
  ok(await ev(() => { const g = window.game, b = window.__b; return g.city.heightAt(b.def.x, b.def.z) > 2 && g.city.heightAt(b.def.x, b.def.z) < b.def.h * 0.5; }), 'heap height written to the height field');
  ok(await ev(() => window.game.city.rubbleGroup.children.length > 0), 'heap baked into static meshes');
  await page.waitForTimeout(4500); await page.screenshot({ path: `${out}/collapse-e-heap.png` });
} finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('collapse OK');
