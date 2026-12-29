// Drives the real game headlessly and saves screenshots.
// node tools/shots.mjs <outDir> <quality> <WxH> "<name>:<js>" ...   js runs in the page with `g` = game, `run(sec)`, `burn(sec)`
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const [out = 'shots', q = 'medium', size = '1280x720', ...jobs] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number); mkdirSync(out, { recursive: true });
const srv = await createServer({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error' }); await srv.listen(); const port = srv.httpServer.address().port;
const b = await pw.chromium.launch({ args: ['--headless=new', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan', '--use-webgpu-adapter=swiftshader', '--disable-vulkan-surface', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: !!process.env.TOUCH, isMobile: !!process.env.TOUCH });
const errs = new Map(); const note = (s) => { errs.set(s, (errs.get(s) ?? 0) + 1); if (errs.get(s) === 1) console.log('  !', s.slice(0, 1400)); };
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) || process.env.LOG) note(m.type() + ': ' + m.text()); }); p.on('pageerror', (e) => note('pageerror: ' + e.message + '\n' + (e.stack ?? '').slice(0, 500)));
await p.goto(`http://localhost:${port}/?test&q=${q}${process.env.ARGS ?? ''}`); await p.waitForFunction(() => window.__ready || document.querySelector('.status')?.textContent.startsWith('BURN could'), null, { timeout: 280000 });
await p.evaluate(() => {
  const g = window.__game; window.g = g; g.autoScale = false; const V = g.camera.position.constructor; window.V3 = V;
  // simulate without drawing, then draw a few frames so temporal filtering settles
  window.run = async (s, dt = 1 / 60) => { const n = Math.round(s / dt), step = Math.max(1, Math.round(n / 40)); void step; for (let i = 0; i < n; i++) { g.simulate(dt); if (i % 6 === 5) await g.renderer.backend.device?.queue.onSubmittedWorkDone(); } };
  window.draw = async (n = 6) => { for (let i = 0; i < n; i++) { g.frame(1 / 60); await g.renderer.backend.device?.queue.onSubmittedWorkDone(); } };
  const el = document.getElementById('c'), over = window.over = document.createElement('canvas'); over.style.cssText = 'position:fixed;inset:0;width:100%;height:100%'; el.after(over);
  window.grab = async () => { const T = g.view.target.constructor, W = g.view.width, H = g.view.height; const rt = new T(W, H, { depthBuffer: false }); g.view.capture = rt; g.frame(1e-4); const d = await g.renderer.readRenderTargetPixelsAsync(rt, 0, 0, W, H); g.view.capture = null; rt.dispose(); over.width = W; over.height = H; const a = new Uint8ClampedArray(W * H * 4); const row = d.length / H; for (let y = 0; y < H; y++) a.set(d.subarray(y * row, y * row + W * 4), y * W * 4); over.getContext('2d').putImageData(new ImageData(a, W, H), 0, 0); };
  window.burn = (s, step = 1 / 15) => { for (let t = 0; t < s; t += step) g.fire.tick(step); };
  const pu = g.player.update, sc = g.seatCamera; window.free = () => { g.player.update = pu; g.seatCamera = sc; };
  window.look = (x, y, z, tx, ty, tz) => { g.player.update = () => { g.input.take(); g.camera.position.set(x, y, z); g.camera.lookAt(tx, ty, tz); }; g.seatCamera = g.player.update; };
  // put a small, fine volume around one thing: same cell size as High at a third of the cost
  window.near = (i, w = 3) => { const c = g.yard[i].group.position; g.volume.steps.value = 80; g.volume.scale = 1; g.view.setSize(g.view.width, g.view.height); g.placeSim(new V(c.x, -0.03, c.z), w); g.solids(g.yard); };
  window.lightAt = (i, dx, dy, dz, s, r = 0.2) => { const b = g.yard[i], q = b.group.position.clone().add(new V(dx, dy, dz)); for (let t = 0; t < s; t += 1 / 15) { b.burnable.heatAt(q, r, 700, 1 / 15); g.fire.tick(1 / 15); } };
});
for (const j of jobs) {
  const i = j.indexOf(':'), name = j.slice(0, i), js = j.slice(i + 1), t = Date.now();
  const r = await p.evaluate(`(async()=>{${js}\n;await draw(${process.env.DRAW ?? 6});${process.env.NOGRAB ? 'over.style.display="none"' : 'await grab()'};return window.info?window.info():''})()`).catch((e) => 'ERR ' + e.message.slice(0, 600));
  if (!name.startsWith('_')) await p.screenshot({ path: `${out}/${name}.png` }); console.log(name, ((Date.now() - t) / 1000).toFixed(1) + 's', r ?? '');
}
for (const [s, n] of errs) if (n > 1) console.log(`  x${n}`, s.slice(0, 120));
await b.close(); await srv.close(); process.exit(0);
