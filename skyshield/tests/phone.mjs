// Phones and tablets, both directions: every control must be on screen, big enough for a thumb and not covered by another; plus real multi-touch play.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url); const { chromium } = require('playwright'); mkdirSync('tests/shots', { recursive: true });
const PORT = process.env.PORT || '5177'; const only = process.argv[2]?.split(','); const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', PORT, '--strictPort'], { stdio: 'pipe' });
await new Promise(r => server.stdout.on('data', d => { if (String(d).includes(PORT)) r(); }));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const errors = [];
const SCREENS = { 'phone-small-upright': [320, 568], 'phone-upright': [360, 740], 'phone-upright-large': [430, 932], 'phone-small-sideways': [568, 320], 'phone-sideways': [844, 390], 'phone-sideways-large': [932, 430], 'tablet-upright': [800, 1280], 'tablet-sideways': [1280, 800], 'tablet-mini-upright': [744, 1133] };
/** Problems with the visible controls: off screen, tiny, or not the thing a tap would hit. Items in scrolling lists are brought into view first. */
const audit = (sel) => { const bad = []; const vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.hidden');
  for (const e of document.querySelectorAll(sel)) { if (!vis(e)) continue; const name = e.id || e.textContent.trim().slice(0, 18); if (e.closest('#cams .row, #tabbody, .card, .bootcard')) e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getBoundingClientRect(); if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) { bad.push(name + ' off screen'); continue; }
    if (r.width < 32 || r.height < 32) bad.push(`${name} too small ${Math.round(r.width)}x${Math.round(r.height)}`);
    for (const [fx, fy] of [[.5, .5], [.12, .2], [.88, .2], [.12, .8], [.88, .8]]) { const h = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy); if (!(h && (e === h || e.contains(h)))) { bad.push(`${name} covered by ${h?.id || h?.tagName}`); break; } } }
  return bad; };
const HUD = '#top button, #rhandle, #cams button', PILOT = '#top button, #rhandle, #stick, #throttle, #pbtns button';
const run = async ([name, [w, h]]) => {
  const T0 = Date.now(); const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true }); const page = await ctx.newPage(); const ev = (f, a) => page.evaluate(f, a);
  const ok = (c, m) => { console.log(c ? '✓' : '✖', name, m); if (!c) errors.push(`ASSERT ${name} ${m}`); }; const clean = async (what, sel) => { const b = await ev(audit, sel); ok(!b.length, `${what}${b.length ? ': ' + b.join(' | ') : ''}`); }; const res = r => ev(r => window.game?.renderer && window.game.renderer.setPixelRatio(r), r); const shot = async n => { await res(1); await page.waitForTimeout(250); await page.screenshot({ path: `tests/shots/${name}-${n}.png` }); await res(0.3); }; // draw coarsely between pictures: only the controls matter here
  page.on('pageerror', e => errors.push(`${name} ${e.message}`)); page.on('console', m => { if (m.type() === 'error') errors.push(`${name} ${m.text()}`); });
  await page.goto(`http://localhost:${PORT}/?city=metro&q=LOW`); await page.waitForSelector('#citypick button'); await clean('start screen', '#citypick button, #qpick button, #enter'); await shot('start');
  await page.tap('#enter'); await page.waitForFunction(() => window.game && window.game.time > 0.3 && !document.getElementById('boot'), null, { timeout: 120000 }); const phone = Math.min(w, h) < 560;
  await ev(() => { const g = window.game; g.setScale(0.25); g.settings.dynamicRes = false; g.settings.npc = 'DISABLED'; }); await res(0.3);
  if (await ev(() => window.game.settings.panelOpen)) await page.tap('#pclose'); await page.waitForTimeout(400);
  await clean('command view', HUD); await shot('city');
  await ev(() => window.game.waves.start()); await page.waitForTimeout(700); await clean('during a wave', HUD);
  // panel: opens, every tab reachable, closes
  await page.tap('#toggleP'); await page.waitForTimeout(400); for (const t of ['WAVE', 'ATTACK', 'DEFENCE', 'CITY', 'DOT', 'ENV', 'SYSTEM']) { await page.tap(`#panel [data-tab="${t}"]`); const b = await ev(audit, '#panel nav button, #pclose'); if (b.length) ok(false, `${t} tab: ${b.join(' | ')}`);
    const o = await ev(() => { const t = document.getElementById('tabbody'); return t.scrollWidth - t.clientWidth; }); if (o > 1) ok(false, `${t} tab too wide by ${o}px`); }
  await page.tap('#panel [data-tab="ATTACK"]'); await shot('panel'); await page.tap('#pclose'); await page.waitForTimeout(400); ok(await ev(() => !window.game.settings.panelOpen), 'panel opens and closes');
  // hangar + flying
  await page.tap('#flybtn'); await clean('hangar', '#modal button'); await ev(() => { document.querySelector('#modal .card').scrollTop = 0; }); await shot('hangar'); await page.tap('#modal [data-hangar="heavy"]'); await page.waitForTimeout(500); await clean('flying (bomber, most buttons)', PILOT);
  const lap = await ev(() => { const R = id => document.getElementById(id)?.getBoundingClientRect(); const hit = (a, b) => a.width && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; const ids = ['ptele', 'radar', 'stick', 'throttle', 'pbtns', 'xhair']; const o = []; ids.forEach((a, i) => ids.slice(i + 1).forEach(b => { if (hit(R(a), R(b))) o.push(a + '+' + b); })); return o; }); ok(!lap.length, `nothing overlaps while flying ${lap.join(' ')}`); await shot('fly');
  if (phone) { // two thumbs at once: steer with one finger while the other holds BOOST, then lift
    const cdp = await ctx.newCDPSession(page); const c = async s => { const b = await page.locator(s).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; }; const s = await c('#stick'), b = await c('#pboost'); const p1 = { x: s.x + s.w * .4, y: s.y, id: 1 }, p2 = { x: b.x, y: b.y, id: 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p1] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p1, p2] });
    ok(await ev(() => window.game.pilot.stick.x > 0.6 && window.game.pilot.boosting), 'steer and boost at the same time'); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); ok(await ev(() => window.game.pilot.stick.x === 0 && !window.game.pilot.boosting), 'letting go releases both'); }
  await page.tap('#pexit'); ok(await ev(() => !window.game.pilot.active), 'EXIT works');
  // pinch zoom, then turn the device mid-game
  const cdp = await ctx.newCDPSession(page); const d0 = await ev(() => window.game.cams.dist); const P = k => [{ x: w / 2 - k, y: h / 2, id: 1 }, { x: w / 2 + k, y: h / 2, id: 2 }]; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: P(20) }); for (const k of [35, 50]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: P(k) }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); ok(await ev(() => window.game.cams.dist) < d0 * 0.7, 'pinch zooms');
  await ev(() => document.fullscreenElement ? document.exitFullscreen() : null); await page.waitForTimeout(300); await page.setViewportSize({ width: h, height: w }); await page.waitForTimeout(600); await clean('after turning the device', HUD);
  ok(await ev(() => Math.abs(window.game.camera.aspect - innerWidth / innerHeight) < 0.01), 'picture fits after turning'); await ctx.close(); console.log('  ' + name + ' took ' + Math.round((Date.now() - T0) / 1000) + ' s'); };
const queue = Object.entries(SCREENS).filter(([n]) => !only || only.includes(n)); try { await Promise.all((only ? [1] : [1, 2, 3]).map(async () => { while (queue.length) { const j = queue.shift(); try { await run(j); } catch (e) { errors.push(`${j[0]}: ${e.message.split('\n').slice(0, 4).join(' ')}`); } } })); } finally { await browser.close(); server.kill(); }
if (errors.length) { console.log('ERRORS:\n' + [...new Set(errors)].join('\n')); process.exit(1); } console.log('phone OK');
