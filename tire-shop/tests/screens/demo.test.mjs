// Whole flows in a real browser. Uses the Playwright already on the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { serve } from '../serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const LAPTOP = { width: 1366, height: 768 }; const WIDE = { width: 1280, height: 800 }; const TALL = { width: 800, height: 1280 };
const OWNER = '258036'; const WORKER = '147096';
let browser; let server; let port = 8200;
before(async () => { browser = await chromium.launch(); server = await serve(port); });
after(async () => { await browser.close(); server.close(); });
const url = () => `http://localhost:${port}/`;
async function shop(viewport = WIDE, who = OWNER) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await ctx.newPage(); page.problems = [];
  page.on('pageerror', (e) => page.problems.push(e.message)); page.on('console', (m) => m.type() === 'error' && page.problems.push(m.text()));
  await page.goto(url()); await login(page, who);
  return page;
}
async function login(page, pin) {
  await page.waitForSelector('.pad');
  if (pin === WORKER) await page.locator('.people button').nth(1).click();
  for (const k of pin) await page.locator('.pad button', { hasText: k }).click();
  await page.waitForSelector('.shell');
}
const at = async (page, path) => { await page.evaluate((p) => { location.hash = `#/${p}`; }, path); await page.waitForFunction((p) => document.querySelector('.content')?.dataset.at === `#/${p}`, path); };
const done = async (page) => { assert.deepEqual(page.problems, []); await page.context().close(); };

test('sell with a bargained price, see the receipt, cancel, find it under Cancelled', async () => {
  const page = await shop();
  await at(page, 'sell');
  await page.fill('.search', '٢٠٥ ٥٥ ١٦'); await page.waitForFunction(() => document.querySelectorAll('.results .row').length === 2);
  for (let i = 1; i <= 4; i++) { await page.locator('.results .row').first().click(); await page.waitForFunction((n) => document.querySelector('.stepper input')?.value === String(n), i); }
  await page.click('.cart .chips .btn >> nth=0');
  await page.locator('dialog input').fill('٣٦٠٠٠٠'); await page.click('dialog .primary');
  await page.waitForFunction(() => document.querySelector('.total').textContent.includes('360,000'));
  const box = await page.locator('.cart .big').boundingBox(); assert.ok(box.y + box.height <= 800, 'finish button visible');
  await page.click('.cart .big');
  await page.waitForSelector('dialog .receipt');
  assert.match(await page.textContent('dialog .receipt'), /360,000/);
  const no = (await page.textContent('dialog .r-row bdi')).trim();
  await page.locator('dialog footer .btn').click();
  await at(page, 'sales'); await page.locator('.rows a.row').first().click();
  await page.waitForSelector('.paper'); await page.click('.actions .danger'); await page.click('dialog .danger');
  await page.waitForSelector('.big-number'); assert.match(await page.textContent('.big-number'), /360,000/);
  await page.locator('dialog footer .btn').click(); await page.waitForSelector('.notice.bad');
  await at(page, 'sales'); await page.click('.filters .tabs button >> nth=1');
  await page.waitForFunction((n) => document.querySelector('.rows .no')?.textContent === n, no);
  assert.equal(await page.locator('.filters button[aria-pressed=true]').textContent(), 'ملغاة');
  await done(page);
});

test('a worker sees no cost or profit, and typed text never runs as code', async () => {
  const page = await shop(WIDE, WORKER);
  for (const p of ['home', 'stock', 'sales', 'settings', 'workers', 'log', 'scrap']) {
    await at(page, p); const s = await page.textContent('.content');
    assert.ok(!/الربح|الكلفة|كلفة/.test(s), p);
    if (['settings', 'workers', 'log', 'scrap'].includes(p)) assert.match(s, /للمالك فقط/);
  }
  await at(page, 'sell'); await page.locator('.results .row:not([disabled])').first().click();
  await page.locator('.cart .chips .btn').nth(2).click();
  await page.locator('dialog input').first().fill('<img src=x onerror=alert(1)>'); await page.click('dialog .primary');
  await page.waitForSelector('.cart .chips .on'); assert.equal(await page.locator('.content img').count(), 0);
  // The unfinished sale survives a refresh and the lock.
  await page.reload(); await login(page, WORKER); await at(page, 'sell');
  await page.waitForSelector('.cart .line'); assert.match(await page.textContent('.cart'), /<img src=x/);
  await done(page);
});

test('five wrong PINs, then refresh: still locked', async () => {
  const page = await shop(); await page.click('.lock');
  for (let i = 0; i < 5; i++) { await page.waitForFunction(() => document.querySelector('.pad') && !document.querySelector('.pad.busy')); for (const k of '902817') await page.locator('.pad button', { hasText: k }).click(); await page.waitForFunction((last) => document.querySelector('.login-pin .form-error').textContent.includes(last ? 'محاولات خاطئة كثيرة' : 'المتبقية'), i === 4); }
  await page.reload(); await page.waitForSelector('.pad');
  for (const k of OWNER) await page.locator('.pad button', { hasText: k }).click();
  await page.waitForFunction(() => document.querySelector('.login-pin .form-error').textContent.includes('محاولات خاطئة كثيرة'));
  await done(page);
});

test('works offline after the first visit, including a restart', async () => {
  const own = await serve(8201); const ctx = await browser.newContext({ viewport: WIDE }); let page = await ctx.newPage();
  await page.goto('http://localhost:8201/'); await login(page, OWNER);
  await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; if (r.active.state !== 'activated') await new Promise((ok) => { r.active.onstatechange = ok; }); });
  const money = await page.textContent('.fig strong');
  await page.close(); own.closeAllConnections(); own.close(); await ctx.setOffline(true);
  page = await ctx.newPage(); await page.goto('http://localhost:8201/'); await login(page, OWNER);
  assert.equal(await page.textContent('.fig strong'), money);
  await at(page, 'sell'); await page.locator('.results .row:not([disabled])').first().click(); await page.click('.cart .big'); await page.waitForSelector('dialog .receipt');
  assert.ok(await page.evaluate(() => document.fonts.check('16px "Noto Sans Arabic"', 'ڕ')));
  await ctx.close();
});

test('back up on a laptop, restore on a tablet', async () => {
  const a = await shop(LAPTOP); await at(a, 'backup');
  const [file] = await Promise.all([a.waitForEvent('download'), a.click('.content .primary')]);
  assert.match(file.suggestedFilename(), /\.tbshop$/); const buffer = await readFile(await file.path());
  await a.click('dialog .primary'); await a.waitForSelector('.backup-line.green'); await at(a, 'home'); const home = await a.textContent('.figs');
  const b = await shop(TALL); await at(b, 'sell'); await b.locator('.results .row:not([disabled])').first().click(); await b.click('.cart .big'); await b.waitForSelector('dialog .receipt'); await b.locator('dialog footer .btn').click();
  await at(b, 'backup');
  const open = async (pass, f = buffer) => { await b.locator('dialog input[type=file]').setInputFiles({ name: 'x.tbshop.txt', mimeType: 'text/plain', buffer: f }); await b.fill('dialog input[type=password]', pass); await b.click('dialog .primary'); };
  await b.click('.content .danger');
  await open('wrong'); await b.waitForSelector('dialog .form-error:not([hidden])');
  await open('demo-2026', Buffer.from('hello')); await b.waitForFunction(() => document.querySelector('dialog .form-error').textContent.includes('تالف'));
  await open('demo-2026'); await b.waitForSelector('.preview'); assert.equal(await b.locator('dialog .warning').count(), 2);
  const [safety] = await Promise.all([b.waitForEvent('download'), b.click('dialog .danger')]); assert.match(safety.suggestedFilename(), /-safety-/);
  await b.waitForFunction(() => document.querySelector('dialog h2')?.textContent.includes('تمت'), null, { timeout: 20000 }); await b.locator('dialog footer .btn').click();
  await login(b, OWNER); await at(b, 'home'); assert.equal(await b.textContent('.figs'), home);
  await done(a); await done(b);
});

test('a due backup is saved by itself at login', async () => {
  const page = await shop(); await page.click('.lock'); await page.waitForSelector('.pad');
  await page.clock.setSystemTime(Date.now() + 2 * 86400e3 + 60000);
  const [file] = await Promise.all([page.waitForEvent('download'), login(page, WORKER)]);
  assert.match(file.suggestedFilename(), /-backup-/); await page.waitForSelector('dialog .filename'); await done(page);
});

test('receipts print at 80 mm and A4, with the sale only', async () => {
  const page = await shop(); await at(page, 'sales'); await page.evaluate(() => { window.print = () => {}; });
  await page.locator('.rows a.row').first().click(); await page.waitForSelector('.paper');
  for (const [i, w] of [[0, 80], [1, 210]]) {
    await page.locator('.actions .btn').nth(i).click();
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
    const boxes = [...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)]; assert.equal(boxes.length, 1, 'one page'); assert.ok(Math.abs(boxes[0][1] / 72 * 25.4 - w) < 1.5);
  }
  await done(page);
});

for (const [name, size] of [['laptop', LAPTOP], ['tablet wide', WIDE], ['tablet tall', TALL], ['phone', { width: 390, height: 844 }]]) {
  test(`${name}: nothing spills out, and touch targets are at least 48 px`, async () => {
    const page = await shop(size);
    for (const lang of ['ar', 'ckb', 'en']) {
      await at(page, 'more'); await page.locator('.content .tabs button', { hasText: { ar: 'العربية', ckb: 'کوردی', en: 'English' }[lang] }).click();
      await page.waitForFunction((l) => document.documentElement.lang === l && document.querySelector('.content')?.children.length, lang);
      for (const p of ['home', 'scan', 'sell', 'stock', 'sales', 'debts', 'warranty', 'more', 'backup', 'settings', 'workers', 'scrap', 'log', 'privacy']) {
        await at(page, p);
        if (p === 'sell') for (const i of [2, -1]) await page.locator('.results .row:not([disabled])').nth(i).click();
        const bad = await page.evaluate(() => {
          const out = []; if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
          for (const e of document.querySelectorAll('.content .panel, .cell b, .cart .btn')) { const r = e.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > innerWidth + 1)) out.push(`${e.className} outside the screen`); }
          for (const e of document.querySelectorAll('button,a,select,input:not([type=checkbox])')) { const r = e.getBoundingClientRect(); if (r.width > 2 && (r.height < 47.5 || r.width < 47.5)) out.push(`${e.className || e.tagName} ${e.textContent.slice(0, 20)} ${r.width | 0}x${r.height | 0}`); }
          return out;
        });
        assert.deepEqual(bad, [], `${lang} ${p}`);
      }
    }
    await done(page);
  });
}
