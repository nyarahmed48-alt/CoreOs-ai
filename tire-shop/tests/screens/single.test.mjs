// The one-file demo, opened straight from disk. Run `npm run single` first.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
const { chromium } = createRequire(import.meta.url)('playwright');
const FILE = new URL('../../build/tire-shop-demo.html', import.meta.url);
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser.close());

async function open(url, viewport) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000); page.problems = []; page.asked = [];
  page.on('pageerror', (e) => page.problems.push(e.message)); page.on('console', (m) => m.type() === 'error' && page.problems.push(m.text()));
  page.on('request', (r) => /^(https?|file):/.test(r.url()) && page.asked.push(r.url()));
  await page.goto(url); await login(page); return page;
}
async function login(page) { await page.waitForSelector('.pad'); for (const k of '258036') await page.locator('.pad button', { hasText: k }).click(); await page.waitForSelector('.shell'); }
async function sell(page) {
  await page.locator('.cell', { hasText: '205/55' }).click(); await page.locator('.results .row').first().click();
  await page.click('.cart .big'); await page.waitForSelector('dialog .receipt');
  const no = (await page.textContent('dialog .r-row bdi')).trim();
  await page.locator('dialog footer .btn').click(); return no;
}
const newest = async (page) => { await page.evaluate(() => { location.hash = '#/sales'; }); await page.waitForSelector('.rows .no'); return (await page.locator('.rows .no').first().textContent()).trim(); };

for (const [name, viewport] of [['laptop', { width: 1366, height: 768 }], ['tablet', { width: 800, height: 1280 }]]) {
  test(`${name}: opens from disk, sells, backs up, and keeps the sale after reopening`, async () => {
    const page = await open(FILE.href, viewport);
    assert.equal(await page.locator('.one-file-note').count(), 0);
    const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'error').length; });
    assert.equal(fonts, 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/file-${name}.png` });
    const no = await sell(page);
    await page.evaluate(() => { location.hash = '#/backup'; });
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.content .primary').first().click()]);
    assert.match(await readFile(await file.path(), 'utf8'), /"app":"tbshop"/);
    await page.reload(); await login(page);
    assert.equal(await newest(page), no);
    assert.deepEqual(page.asked.filter((u) => !u.startsWith(FILE.href)), []); assert.deepEqual(page.problems, []);
    await page.context().close();
  });
}

test('without storage it still sells, and says that changes are cleared', async () => {
  const html = await readFile(FILE);
  const server = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': 'sandbox allow-scripts allow-downloads' }).end(html));
  await new Promise((r) => { server.listen(8240, r); });
  try {
    const page = await open('http://localhost:8240/', { width: 800, height: 1280 });
    assert.match(await page.textContent('.one-file-note'), /Changes are cleared/);
    const no = await sell(page); assert.equal(await newest(page), no);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/file-memory.png` });
    assert.deepEqual(page.problems, []); await page.context().close();
  } finally { server.close(); }
});
