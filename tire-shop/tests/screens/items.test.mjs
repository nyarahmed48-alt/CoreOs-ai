// Barcode mode, removing items, and tires shown by name.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serve } from '../serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
let browser; let server; const URL_ = 'http://localhost:8260/';
before(async () => { browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }); server = await serve(8260); });
after(async () => { await browser.close(); server.close(); });
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
async function shop(pin, viewport = { width: 1280, height: 800 }, init) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 }); const page = await ctx.newPage(); page.setDefaultTimeout(8000); page.problems = [];
  page.on('pageerror', (e) => page.problems.push(e.message)); page.on('console', (m) => m.type() === 'error' && page.problems.push(m.text()));
  if (init) await page.addInitScript(init);
  await page.goto(URL_); await page.waitForSelector('.pad'); if (pin === '147096') await page.locator('.people button').nth(1).click();
  for (const k of pin) await page.locator('.pad button', { hasText: k }).click();
  await page.waitForSelector('.shell'); return page;
}
const at = async (page, p) => { await page.evaluate((x) => { location.hash = `#/${x}`; }, p); await page.waitForFunction((x) => document.querySelector('.content')?.dataset.at === `#/${x}`, p); };
const scan = async (page, code) => { await page.keyboard.type(code); await page.keyboard.press('Enter'); };
const done = async (page) => { assert.deepEqual(page.problems, []); await page.context().close(); };

test('tires are named on the home screen and in stock', async () => {
  for (const [name, size] of [['w', undefined], ['phone', { width: 390, height: 844 }]]) {
    const page = await shop('258036', size);
    await page.waitForSelector('.rack'); assert.deepEqual((await page.locator('.rack h2').allTextContents()), ['إطارات', 'بطاريات']); await shot(page, `n-home-${name}`);
    await at(page, 'stock'); assert.deepEqual(await page.locator('.part-head').evaluateAll((x) => x.map((e) => e.childNodes[1].textContent)), ['إطارات', 'بطاريات']);
    assert.equal(await page.locator('.parts section').first().locator('li').count(), 8); await shot(page, `n-stock-${name}`);
    await done(page);
  }
});

test('barcode mode: a scanner adds items wherever the focus is, and quick scans all count', async () => {
  const page = await shop('258036'); await page.locator('.finder .btn').nth(1).click(); await page.waitForSelector('.scan');
  await scan(page, '8808563001'); await page.waitForSelector('.scan-out.ok');
  await page.locator('.stepper button').nth(1).click(); await page.waitForFunction(() => document.querySelector('.stepper input').value === '2');
  await scan(page, '8808563001'); await scan(page, '8808563001'); await scan(page, '4016987101');
  await page.waitForFunction(() => document.querySelectorAll('.line').length === 2);
  assert.equal(await page.locator('.stepper input').first().inputValue(), '4'); await shot(page, 'n-scan');
  await scan(page, '٩٩٩٩٠٠٠٠'); await page.waitForSelector('.scan-out.bad'); await shot(page, 'n-scan-unknown');
  await page.click('.scan-out .btn'); assert.ok((await page.locator('dialog input').evaluateAll((x) => x.map((e) => e.value))).some((v) => /٩٩٩٩٠٠٠٠|99990000/.test(v)));
  await page.locator('dialog footer .btn').nth(1).click();
  await page.locator('.scan .chips .btn').last().click(); await page.waitForSelector('.scan-out.ok');
  await page.click('.cart .big'); await page.waitForSelector('dialog .receipt'); await done(page);
});

test('barcode mode: the camera adds once per showing, and turns off on leaving', async () => {
  const page = await shop('147096', { width: 390, height: 844 }, () => {
    globalThis.seen = ''; globalThis.BarcodeDetector = class { static async getSupportedFormats() { return ['ean_13']; } async detect() { return globalThis.seen ? [{ rawValue: globalThis.seen }] : []; } };
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => (globalThis.cam = await real(c));
  });
  await at(page, 'scan'); await page.locator('.scan .chips .btn').first().click(); await page.waitForSelector('.scan video:not([hidden])');
  const show = (c) => page.evaluate((x) => { globalThis.seen = x; }, c); const n = () => page.locator('.stepper input').first().inputValue();
  await show('8808956004'); await page.waitForSelector('.scan-out.ok'); await page.waitForTimeout(1600); assert.equal(await n(), '1');
  await show(''); await page.waitForTimeout(1500); await show('8808956004'); await page.waitForFunction(() => document.querySelector('.stepper input').value === '2');
  await at(page, 'home'); await page.waitForFunction(() => globalThis.cam.getTracks().every((t) => t.readyState === 'ended')); await done(page);
});

test('scan in stock opens the item; the owner removes it and brings it back; a worker cannot', async () => {
  const page = await shop('258036'); await at(page, 'stock');
  await page.locator('.actions .btn').first().click(); await page.waitForSelector('dialog .scan'); await scan(page, '8697322008');
  await page.waitForFunction(() => location.hash.startsWith('#/product/')); assert.equal(await page.locator('dialog').count(), 0); await page.waitForSelector('.actions .danger');
  await at(page, 'stock'); const count = () => page.locator('.parts li').count(); assert.equal(await count(), 12);
  await page.locator('.with-act .icon-btn').first().click(); await page.waitForSelector('dialog .danger'); await shot(page, 'n-remove');
  await page.click('dialog .danger'); await page.waitForFunction(() => document.querySelectorAll('.parts li').length === 11);
  await page.locator('.filters .tabs').nth(1).locator('button').last().click(); await page.waitForFunction(() => document.querySelectorAll('.parts li').length === 1); await shot(page, 'n-removed');
  await page.click('.with-act > .btn'); await page.waitForSelector('.parts .empty');
  await page.locator('.filters .tabs').nth(1).locator('button').first().click(); await page.waitForFunction(() => document.querySelectorAll('.parts li').length === 12); await done(page);
  const w = await shop('147096'); await at(w, 'stock'); assert.equal(await w.locator('.with-act .icon-btn').count(), 0); assert.equal(await w.locator('.filters .tabs').nth(1).locator('button').count(), 3); await done(w);
});
