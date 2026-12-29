import 'fake-indexeddb/auto';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { open, read, tx } from '../../app/js/storage/storage.js';
import * as auth from '../../app/js/logic/auth.js';
import * as stock from '../../app/js/logic/stock.js';
import * as sales from '../../app/js/logic/sales.js';
import * as cust from '../../app/js/logic/customers.js';
import * as war from '../../app/js/logic/warranty.js';
import * as bak from '../../app/js/logic/backup.js';
import * as set from '../../app/js/logic/settings.js';
import { seedDemo, DEMO } from '../../app/js/logic/demo.js';
import { setClock } from '../../app/js/logic/clock.js';
import { BACKUP_STORES } from '../../app/js/storage/schema.js';

const OWNER = '258036'; const WORKER = '147096';
let n = 0; let owner; let worker; let clock;
const err = (key) => (e) => { assert.equal(e.key, key); return true; };
const dump = () => read(BACKUP_STORES, async (t) => {
  const o = {}; for (const s of BACKUP_STORES) o[s] = await t.all(s); return o;
});
const business = async () => { const { activityLog, users, ...rest } = await dump(); return rest; };
const tire = (x = {}) => stock.saveProduct({ type: 'tire', brand: 'Hankook', model: 'V', width: 205, profile: 55, rim: 16, sellPrice: 100000, minStock: 2, ...x });
const battery = (x = {}) => stock.saveProduct({ type: 'battery', brand: 'Varta', model: 'B', ah: 70, cca: 600, voltage: 12, warrantyMonths: 12, sellPrice: 150000, minStock: 1, ...x });
const line = (productId, qty, x = {}) => ({ kind: 'product', productId, qty, ...x });
const qty = async (id) => (await stock.getProduct(id)).qty;
const as = async (who) => { auth.logout(); await (who === 'owner' ? auth.login(owner.id, OWNER) : auth.login(worker, WORKER)); };

beforeEach(async () => {
  clock = Date.parse('2026-12-01T09:00:00Z');
  setClock(() => (clock += 10));
  auth.logout();
  await open(`t${n++}`);
  owner = await auth.createOwner('Owner', OWNER);
  await auth.login(owner.id, OWNER);
  worker = await auth.saveWorker({ name: 'W', pin: WORKER, perms: {} });
});

test('two batches with different costs: profit is correct', async () => {
  const p = await tire();
  await stock.receive({ productId: p, qty: 2, cost: 60000 });
  await stock.receive({ productId: p, qty: 5, cost: 70000 });
  const id = await sales.finishSale({ items: [line(p, 4)] });
  assert.equal((await sales.saleProfit(id)).profit, 400000 - 2 * 60000 - 2 * 70000);
  assert.equal(await qty(p), 3);
});

test('cancel reverses stock, debt, trade-in and warranty', async () => {
  const b = await battery();
  await stock.receive({ productId: b, qty: 3, cost: 100000 });
  const id = await sales.finishSale({ items: [line(b, 1, { serials: ['S-1'] })], customer: { name: 'Ali', phone: '0750 1' }, tradeIn: [{ size: 'medium', count: 1 }], paid: 40000 });
  const s = await sales.getSale(id);
  assert.equal(s.total, 140000); assert.equal(s.debt, 100000);
  await cust.payDebt(s.customerId, 30000);
  const r = await sales.cancelSale(id, 'changed mind');
  assert.deepEqual(r, { refund: 70000, debtReversed: 70000, scrapKept: 0 });
  assert.equal(await qty(b), 3);
  assert.equal((await cust.getCustomer(s.customerId)).balance, 0);
  assert.equal((await sales.scrapSummary()).find((x) => x.size === 'medium').held, 0);
  assert.equal((await war.findWarranties('S-1'))[0].status, 'cancelled');
  assert.equal((await sales.dayReport()).profit, 0);
  await assert.rejects(sales.cancelSale(id, 'again'), err('err.alreadyCancelled'));
  assert.deepEqual((await sales.listSales({ tab: 'cancelled' })).map((x) => x.id), [id]);
  assert.equal((await sales.listSales({ tab: 'done' })).length, 0);
});

test('cancel after the scrap was sold keeps the scrap record and refunds its value', async () => {
  const b = await battery();
  await stock.receive({ productId: b, qty: 1, cost: 1 });
  const id = await sales.finishSale({ items: [line(b, 1)], tradeIn: [{ size: 'medium', count: 1 }] });
  await sales.sellScrap({ size: 'medium', count: 1, amount: 12000 });
  assert.deepEqual(await sales.cancelSale(id, 'x'), { refund: 150000, debtReversed: 0, scrapKept: 1 });
  assert.equal((await sales.scrapSummary())[1].held, 0);
});

test('cancel is refused after a warranty replacement', async () => {
  const b = await battery();
  await stock.receive({ productId: b, qty: 3, cost: 100000 });
  const id = await sales.finishSale({ items: [line(b, 1, { serials: ['A9'] })] });
  const [w] = await war.findWarranties('a9');
  await war.addClaim({ warrantyId: w.id, result: 'replaced', serial: 'B9' });
  assert.equal(await qty(b), 1);
  const [fresh] = await war.findWarranties('B9');
  assert.equal(fresh.endAt, w.endAt); assert.equal(fresh.saleId, id);
  assert.equal((await sales.dayReport()).warrantyCost, 100000);
  const before = await business();
  await assert.rejects(sales.cancelSale(id, 'x'), err('err.cancelReplaced'));
  assert.deepEqual(await business(), before);
});

test('price changes never alter old sales', async () => {
  const p = await tire();
  await stock.receive({ productId: p, qty: 5, cost: 60000 });
  const id = await sales.finishSale({ items: [line(p, 1)] });
  const before = await sales.getSale(id);
  await stock.saveProduct({ ...(await stock.getProduct(p)), sellPrice: 130000, brand: 'New' });
  assert.deepEqual(await sales.getSale(id), before);
});

test('selling more than the stock saves nothing', async () => {
  const p = await tire(); const q = await tire({ width: 215 });
  await stock.receive({ productId: p, qty: 5, cost: 1 });
  await stock.receive({ productId: q, qty: 1, cost: 1 });
  const before = await business();
  await assert.rejects(sales.finishSale({ items: [line(p, 2), line(q, 2)], customer: { name: 'Z' } }), err('err.stock'));
  assert.deepEqual(await business(), before);
  await assert.rejects(stock.adjust({ batchId: (await stock.getProduct(q)).batches[0].id, qty: -2, reason: 'lost' }), err('err.stock'));
});

test('a failure in the middle of a transaction leaves nothing behind', async () => {
  const before = await business();
  await assert.rejects(tx(['products', 'sales'], async (t) => { await t.add('products', { a: 1 }); await t.add('sales', { a: 1 }); throw new Error('crash'); }));
  assert.deepEqual(await business(), before);
});

test('quantity always equals the sum of movements', async () => {
  const p = await tire();
  const b1 = await stock.receive({ productId: p, qty: 5, cost: 1 });
  await stock.receive({ productId: p, qty: 5, cost: 1 });
  const id = await sales.finishSale({ items: [line(p, 7)] });
  await stock.adjust({ batchId: b1, qty: 2, reason: 'count' });
  await sales.cancelSale(id, 'x');
  const { batches, movements } = await stock.getProduct(p);
  for (const b of batches) assert.equal(b.qty, movements.filter((m) => m.batchId === b.id).reduce((a, m) => a + m.qty, 0));
  assert.equal(await qty(p), 12);
});

test('discounts: amount, percent, bargained price, switch and worker limit', async () => {
  const p = await tire();
  await stock.receive({ productId: p, qty: 50, cost: 60000 });
  const go = async (discount) => (await sales.getSale(await sales.finishSale({ items: [line(p, 4)], discount }))).total;
  assert.equal(await go({ mode: 'amount', value: 15000 }), 385000);
  assert.equal(await go({ mode: 'percent', value: 7 }), 372000);
  assert.equal(await go({ mode: 'final', value: '٣٥٠٬٠٠٠' }), 350000);
  await assert.rejects(go({ mode: 'final', value: 500000 }), err('err.discountRange'));
  await as('worker');
  await assert.rejects(go({ mode: 'amount', value: 1000 }), err('err.permission'));
  await as('owner');
  await auth.saveWorker({ id: worker, name: 'W', perms: { discount: true } });
  await as('worker');
  assert.equal(await go({ mode: 'final', value: 360000 }), 360000);
  await assert.rejects(go({ mode: 'final', value: 359000 }), err('err.discountLimit'));
  await as('owner');
  await set.saveSettings({ features: { discounts: false } });
  await assert.rejects(go({ mode: 'amount', value: 1000 }), err('err.featureOff'));
});

test('a worker never receives cost or profit, and cannot do what is not allowed', async () => {
  const p = await tire();
  const b = await stock.receive({ productId: p, qty: 5, cost: 61357 });
  const id = await sales.finishSale({ items: [line(p, 1)] });
  await as('worker');
  const seen = JSON.stringify([await stock.listProducts(), await stock.getProduct(p), await sales.listSales(), await sales.getSale(id),
    await sales.dayReport(), await cust.listCustomers(), await war.findWarranties(), await set.getSettings()]);
  assert.ok(!/61357|"cost|profit/i.test(seen));
  const denied = [() => stock.batchCosts(p), () => stock.missingCosts(), () => stock.fillCost(b, 1), () => sales.saleProfit(id), () => sales.scrapSummary(),
    () => auth.listWorkers(), () => auth.readLog(), () => set.saveSettings({ shopName: 'x' }), () => bak.openBackup('{}', 'x'), () => bak.restore({}),
    () => bak.setPassword('12345678', '12345678'), () => tire(), () => cust.openingBalance({ name: 'a', amount: 1 })];
  for (const f of denied) await assert.rejects(f(), err('err.ownerOnly'));
  await assert.rejects(stock.receive({ productId: p, qty: 1 }), err('err.permission'));
  await assert.rejects(sales.cancelSale(id, 'x'), err('err.permission'));
  await assert.rejects(sales.finishSale({ items: [line(p, 1)], paid: 0, customer: { name: 'A' } }), err('err.permission'));
});

test('a worker adds stock without cost; the owner fills it in once', async () => {
  const p = await tire();
  await auth.saveWorker({ id: worker, name: 'W', perms: { stock: true } });
  await as('worker');
  await assert.rejects(stock.receive({ productId: p, qty: 3, cost: 5 }), err('err.ownerOnly'));
  const b = await stock.receive({ productId: p, qty: 3 });
  const id = await sales.finishSale({ items: [line(p, 2)] });
  await as('owner');
  assert.equal((await sales.saleProfit(id)).missing, true);
  assert.equal((await stock.missingCosts()).length, 1);
  await stock.fillCost(b, 80000);
  assert.deepEqual(await sales.saleProfit(id), { cost: 160000, profit: 40000, missing: false });
  await assert.rejects(stock.fillCost(b, 1), err('err.costSet'));
});

test('five wrong PINs lock the user, also after reopening, and longer the next time', async () => {
  const wrong = () => auth.login(worker, '999111');
  for (let i = 4; i; i--) await assert.rejects(wrong(), err('err.pinWrong'));
  await assert.rejects(wrong(), err('err.locked'));
  await open(`t${n - 1}`);
  await assert.rejects(auth.login(worker, WORKER), err('err.locked'));
  clock += 5 * 60000 + 1000;
  for (let i = 4; i; i--) await assert.rejects(wrong(), err('err.pinWrong'));
  await assert.rejects(wrong(), (e) => e.vars.min === 10);
  for (const easy of ['000000', '123456', '654321', '123123', '121212']) assert.throws(() => auth.checkPin(easy), err('err.pinEasy'));
});

test('search: sizes, digits, Ah, barcode', async () => {
  const p = await tire({ barcode: '880123' }); await tire({ width: 215, profile: 60, rim: 17 }); const b = await battery({ ah: 74 });
  for (const q of ['205 55 16', '205/55R16', '2055516', '٢٠٥ ٥٥ ١٦', '۲۰۵۵۵۱۶', '880123', 'hankook 205']) assert.deepEqual((await stock.listProducts({ query: q })).map((x) => x.id), [p], q);
  assert.deepEqual((await stock.listProducts({ query: '74ah' })).map((x) => x.id), [b]);
  assert.equal((await stock.findBarcode('٨٨٠١٢٣')).id, p);
});

test('backup opens on another device with every number and PIN the same', async () => {
  auth.logout(); await tx([...BACKUP_STORES, 'device'], async (t) => { for (const s of [...BACKUP_STORES, 'device']) await t.clear(s); });
  await seedDemo();
  const boss = (await auth.loginList())[0];
  await auth.login(boss.id, DEMO.ownerPin);
  const file = await bak.makeBackup();
  assert.match(file.name, /-backup-\d{4}-\d\d-\d\d-\d{4}\.tbshop$/);
  assert.ok(!file.text.includes('0750'));
  const before = await business(); const report = await sales.dayReport();
  await open(`t${n++}`);
  const o2 = await auth.createOwner('New', OWNER); await auth.login(o2.id, OWNER);
  const empty = await dump();
  const parsed = JSON.parse(file.text);
  await assert.rejects(bak.openBackup(file.text, 'wrong-password'), err('err.fileOpen'));
  await assert.rejects(bak.openBackup(JSON.stringify({ ...parsed, data: `AAAA${parsed.data.slice(4)}` }), DEMO.password), err('err.fileOpen'));
  await assert.rejects(bak.openBackup(file.text.slice(0, 500), DEMO.password), err('err.fileBad'));
  await assert.rejects(bak.openBackup('{"a":1}', DEMO.password), err('err.fileOther'));
  assert.deepEqual(await dump(), empty);
  await bak.restore(await bak.openBackup(file.text, DEMO.password));
  assert.deepEqual(await business(), before);
  auth.logout();
  await auth.login(boss.id, DEMO.ownerPin);
  assert.deepEqual(await sales.dayReport(), report);
  await bak.makeBackup();
});

test('backup falls due after the chosen number of days', async () => {
  await tx(['device'], (t) => t.put('device', { id: 'info', name: 'x' }));
  await bak.setPassword('12345678', '12345678'); await bak.makeBackup();
  assert.equal((await bak.backupStatus()).level, 'green');
  clock += 2 * 86400e3; assert.deepEqual([(await bak.backupStatus()).due, (await bak.backupStatus()).level], [true, 'amber']);
  clock += 86400e3; assert.equal((await bak.backupStatus()).level, 'red');
});

test('switching features off and on loses nothing', async () => {
  const before = await business();
  const all = (v) => ({ features: Object.fromEntries(set.FEATURES.map((f) => [f, v])) });
  await set.saveSettings(all(false)); await set.saveSettings(all(true));
  const after = await business(); delete before.settings; delete after.settings;
  assert.deepEqual(after, before);
});

test('customer details are removed only when nothing is owed', async () => {
  const id = await cust.openingBalance({ name: 'Omar', phone: '0750 9', amount: 5000 });
  await assert.rejects(cust.removeDetails(id), err('err.hasDebt'));
  await cust.payDebt(id, 5000); await cust.removeDetails(id);
  assert.ok(!JSON.stringify(await dump()).includes('Omar'));
});

test('a removed item leaves stock and selling, keeps its history, and comes back with its stock', async () => {
  const p = await tire({ barcode: '12345678' }); await stock.receive({ productId: p, qty: 5, cost: 1000 });
  const sale = await sales.finishSale({ items: [line(p, 1)] });
  await as('worker'); await assert.rejects(stock.removeProduct(p), err('err.ownerOnly')); await as('owner');
  await stock.removeProduct(p);
  assert.equal((await stock.listProducts()).length, 0); assert.equal(await stock.findBarcode('12345678'), null);
  await assert.rejects(sales.finishSale({ items: [line(p, 1)] }), err('err.removed'));
  await assert.rejects(stock.receive({ productId: p, qty: 1 }), err('err.removed'));
  assert.equal((await sales.getSale(sale)).lines[0].productId, p);
  await sales.cancelSale(sale, 'returned'); assert.equal(await qty(p), 5);
  const other = await tire({ barcode: '12345678' });
  await assert.rejects(stock.restoreProduct(p), err('err.barcode'));
  await stock.removeProduct(other); await stock.restoreProduct(p);
  assert.deepEqual((await stock.listProducts()).map((x) => [x.id, x.qty]), [[p, 5]]);
  assert.ok((await auth.readLog()).some((l) => l.action === 'productRemove'));
});
