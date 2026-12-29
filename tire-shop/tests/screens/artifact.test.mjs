// The claude.ai page, inside a sandboxed frame like the one it runs in. Run `npm run single` first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
const { chromium } = createRequire(import.meta.url)('playwright');

for (const [name, sandbox] of [['with storage', 'allow-scripts allow-same-origin allow-forms'], ['without storage', 'allow-scripts allow-forms']]) {
  test(`claude.ai page ${name}: sell, scan, stock, backup`, async () => {
    const html = await readFile(new URL('../../build/artifact/index.html', import.meta.url));
    const server = createServer((q, res) => { res.writeHead(200, { 'content-type': 'text/html' }).end(q.url === '/page' ? html : `<body style="margin:0"><iframe src="/page" sandbox="${sandbox}" style="border:0;width:100vw;height:100vh"></iframe>`); });
    await new Promise((r) => { server.listen(0, r); }); const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(8000); const problems = [];
      page.on('pageerror', (e) => problems.push(e.message)); page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
      await page.addInitScript(() => { globalThis.claude = { use: async () => ({ save: async (f) => { if (globalThis.no) throw { code: 'declined' }; globalThis.saved = f; } }) }; });
      await page.goto(`http://localhost:${server.address().port}/`); const f = page.frames()[1];
      await f.waitForSelector('.pad'); for (const k of '258036') await f.locator('.pad button', { hasText: k }).click();
      await f.waitForSelector('.rack'); await f.locator('.cell', { hasText: '205/55' }).click(); await f.waitForFunction(() => document.querySelectorAll('.results .row').length === 2);
      await f.locator('.results .row').first().click(); await f.click('.cart .big'); await f.waitForSelector('dialog .receipt');
      assert.equal(await f.locator('dialog .chips .btn').count(), 0); await f.locator('dialog footer .btn').click();
      await f.locator('.mode .btn').nth(1).click(); await f.waitForSelector('.scan'); await f.locator('.scan .chips .btn').last().click(); await f.waitForSelector('.scan-out.ok');
      await f.click('[data-nav=stock]'); await f.waitForSelector('.parts'); await f.click('[data-nav=more]'); await f.locator('.menu').first().click();
      await f.evaluate(() => { globalThis.no = true; }); await f.click('.content .primary'); await f.waitForSelector('.toast.bad'); assert.equal(await f.locator('.backup-line.green').count(), 0);
      await f.evaluate(() => { globalThis.no = false; }); await f.click('.content .primary'); await f.waitForSelector('dialog .filename');
      assert.match(await f.evaluate(() => globalThis.saved.filename), /\.tbshop\.txt$/); assert.equal(await f.evaluate(() => location.hash), '');
      assert.deepEqual(problems, []);
    } finally { await browser.close(); server.close(); }
  });
}
