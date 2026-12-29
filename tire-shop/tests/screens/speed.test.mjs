import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serve } from '../serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
test('2,000 products and 20,000 sales: every search answers in under half a second', async () => {
  const server = await serve(8210); const browser = await chromium.launch(); const page = await browser.newPage();
  try {
    await page.goto('http://localhost:8210/'); await page.waitForSelector('.pad');
    const times = await page.evaluate(async () => {
      const db = await import('/js/storage/storage.js'); const stock = await import('/js/logic/stock.js'); const sales = await import('/js/logic/sales.js'); const auth = await import('/js/logic/auth.js'); const war = await import('/js/logic/warranty.js');
      await auth.login((await auth.loginList())[0].id, '258036');
      const pad = (n) => String(n).padStart(6, '0');
      await db.tx(['products', 'batches', 'sales', 'customers', 'warranties'], async (t) => {
        for (let i = 0; i < 2000; i++) { t.putRaw('products', { id: `p${i}`, type: 'tire', brand: `Brand${i % 40}`, model: `M${i}`, width: 155 + (i % 15) * 10, profile: 40 + (i % 8) * 5, rim: 13 + (i % 9), sellPrice: 1000, minStock: 1, barcode: `77${pad(i)}` }); t.putRaw('batches', { id: `b${i}`, productId: `p${i}`, qty: 5, received: 5, dot: '1025', receivedAt: '2026-01-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z' }); }
        for (let i = 0; i < 5000; i++) t.putRaw('customers', { id: `c${i}`, name: `Name ${i}`, phone: `0770${pad(i)}` });
        for (let i = 0; i < 20000; i++) t.putRaw('sales', { id: `s${i}`, no: 5000 + i, lines: [{ kind: 'tire', name: 'X', qty: 1, price: 1, batches: [] }], net: 1, total: 1, paid: 1, debt: 0, customerId: `c${i % 5000}`, createdAt: new Date(1.75e12 + i * 6e5).toISOString() });
        for (let i = 0; i < 5000; i++) t.putRaw('warranties', { id: `w${i}`, saleId: `s${i}`, serial: `ZZ${pad(i)}`, serialKey: `zz${pad(i)}`, customerId: `c${i}`, startAt: '2026-01-01T00:00:00Z', endAt: '2027-01-01T00:00:00Z' });
      });
      const out = {};
      const time = async (name, fn, want) => { const a = performance.now(); const r = await fn(); out[name] = Math.round(performance.now() - a); if (r.length < want) throw new Error(name); };
      await time('size', () => stock.listProducts({ query: '205 55 16' }), 1);
      await time('all products', () => stock.listProducts({}), 200);
      await time('sales list', () => sales.listSales({}), 100);
      await time('sales by phone', () => sales.listSales({ query: '0770004321' }), 4);
      await time('sales by serial', () => sales.listSales({ query: 'ZZ004321' }), 1);
      await time('sales by number', () => sales.listSales({ query: '6200' }), 1);
      await time('warranty', () => war.findWarranties('0770004321'), 1);
      return out;
    });
    console.log(times);
    for (const [k, v] of Object.entries(times)) assert.ok(v < 500, `${k}: ${v} ms`);
  } finally { await browser.close(); server.close(); }
});
