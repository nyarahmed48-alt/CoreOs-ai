// Plays the built game through real input events and reports errors. node tools/live.mjs <outDir> tablet|phone|desktop|portrait
import { preview } from 'vite';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const [out = 'shots', kind = 'tablet'] = process.argv.slice(2), touch = kind !== 'desktop', [w, h] = { tablet: [1180, 820], portrait: [820, 1180], phone: [844, 390], desktop: [1280, 720] }[kind]; mkdirSync(out, { recursive: true });
const srv = await preview({ preview: { port: 0 }, logLevel: 'error' }), port = srv.httpServer.address().port;
const b = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }), p = await c.newPage(), bad = new Set();
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|GPU stall|outsideRenderPass/.test(m.text())) bad.add(m.type() + ': ' + m.text().slice(0, 300)); }); p.on('pageerror', (e) => bad.add('pageerror: ' + e.message)); p.on('requestfailed', (r) => bad.add('failed: ' + r.url()));
const shot = (n) => p.screenshot({ path: `${out}/${kind}-${n}.png`, timeout: 60000 }), st = () => p.evaluate(() => { const g = window.__game; return { mode: g.mode, match: g.matches.state, lit: g.campLit, thrown: g.matches.pool.filter((f) => f.used).length, touch: g.input.touch, x: +g.player.pos.x.toFixed(2), z: +g.player.pos.z.toFixed(2), yaw: +g.player.yaw.toFixed(2) }; });
const until = (f) => p.waitForFunction(f, null, { timeout: 60000, polling: 100 }), press = (sel) => (touch ? p.tap(sel) : p.click(sel)), say = async (l) => console.log(kind, l, JSON.stringify(await st()));
// the same kind of policy a strict host applies
await c.route('**/*', async (r) => { const q = await r.fetch(); await r.fulfill({ response: q, headers: { ...q.headers(), 'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src blob:" } }); });
await p.goto(`http://localhost:${port}/?webgl&debug&q=low`); await p.waitForSelector('.choices:not([hidden])', { timeout: 90000 }); await p.evaluate(() => { window.__game.view.setSize = ((f, v) => (a, b) => f.call(v, Math.round(a / 3), Math.round(b / 3)))(window.__game.view.setSize, window.__game.view); window.__game.resize(); });
await press('text=Pick a size'); await until(() => window.__game.mode === 'camp'); await press('text=Light the fire'); await until(() => window.__game.campLit); await say('camp lit by button'); await shot('camp');
await press('text=Back'); await press('text=Walk up to'); await until(() => window.__game.mode === 'yard');
if (touch) {
  await press('.pad.main'); await until(() => window.__game.matches.state === 'lit'); await say('match struck'); await shot('lit'); await p.touchscreen.tap(w * 0.6, h * 0.45); await until(() => window.__game.matches.pool.some((f) => f.used)); await say('tap to throw');
  const cdp = await c.newCDPSession(p), ev = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id })) });
  await ev('touchStart', [[w * 0.2, h * 0.7, 1]]); await ev('touchMove', [[w * 0.2, h * 0.7 - 50, 1]]); await ev('touchStart', [[w * 0.2, h * 0.7 - 50, 1], [w * 0.6, h * 0.3, 2]]); await ev('touchMove', [[w * 0.2, h * 0.7 - 50, 1], [w * 0.6 + 60, h * 0.3, 2]]); await p.waitForTimeout(3500); await say('walk + look'); await ev('touchEnd', []);
} else {
  await p.mouse.move(w / 2, h / 2); await p.mouse.click(w / 2, h / 2); await p.waitForTimeout(800); await p.mouse.down(); await p.waitForTimeout(400); await p.mouse.up(); await until(() => window.__game.matches.state === 'lit'); await say('match struck'); await shot('lit');
  await p.keyboard.press('g'); await until(() => window.__game.matches.pool.some((f) => f.used)); await say('G to throw'); await p.keyboard.down('w'); await p.waitForTimeout(3000); await p.keyboard.up('w'); await say('walk'); await p.keyboard.press('m'); await p.waitForTimeout(500); await shot('menu'); await p.keyboard.press('r');
}
console.log(kind, 'problems:', bad.size ? [...bad].join('\n') : 'none'); await b.close(); process.exit(0);
