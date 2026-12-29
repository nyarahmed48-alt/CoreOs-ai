import { read, tx, uuid } from '../storage/storage.js';
import { need, needLogin, needOwner, isOwner, log, user } from './session.js';
import { AppError, productName, round250, wholeNumber, serialKey, norm, onlyDigits } from './text.js';
import { addMonths, nowIso, dayRange } from './clock.js';
import { DEFAULTS, TRADE_SIZES } from './settings.js';
import { take, move } from './stock.js';
import { resolveCustomer, balanceOf, matchCustomer } from './customers.js';

// Works out a discount in IQD. `final` is bargaining: the price both sides agreed on.
export function discountAmount(discount, subtotal) {
  if (!discount || discount.value === '' || discount.value == null) return 0;
  const v = wholeNumber(discount.value);
  let off;
  if (discount.mode === 'percent') { if (v > 100) throw new AppError('err.number'); off = Math.min(subtotal, round250(subtotal * v / 100)); }
  else if (discount.mode === 'final') off = subtotal - v;
  else off = v;
  if (off < 0 || off > subtotal) throw new AppError('err.discountRange');
  return off;
}

export function checkDiscount(off, subtotal, s) {
  if (!off) return;
  if (!s.features.discounts) throw new AppError('err.featureOff');
  need('discount');
  if (!isOwner() && off > subtotal * s.discountLimit / 100) throw new AppError('err.discountLimit', { n: s.discountLimit });
}

export function tradeInTotal(items, s) {
  return (items || []).reduce((sum, i) => {
    const custom = i.value !== undefined && i.value !== '' && i.value !== null;
    if (custom && !isOwner()) throw new AppError('err.ownerOnly');
    return sum + i.count * (custom ? wholeNumber(i.value) : s.tradeIn[i.size]);
  }, 0);
}

const SALE_STORES = ['settings', 'products', 'services', 'batches', 'batchCosts', 'movements', 'sales', 'saleCosts', 'customers',
  'debtEntries', 'warranties', 'scrap', 'activityLog'];

export async function finishSale(draft) {
  needLogin();
  if (!draft.items?.length) throw new AppError('err.emptySale');
  return tx(SALE_STORES, async (t) => {
    const s = { ...DEFAULTS, ...await t.get('settings', 'shop') };
    const saleId = uuid();
    const lines = []; const costs = []; const units = [];
    for (const item of draft.items) {
      if (!Number.isInteger(item.qty) || item.qty < 1) throw new AppError('err.number');
      if (item.kind === 'service') {
        const sv = await t.get('services', item.serviceId);
        if (!sv || !s.features.services) throw new AppError('err.featureOff');
        lines.push({ kind: 'service', name: sv.name, qty: item.qty, price: sv.price });
        costs.push([]);
        continue;
      }
      const p = await t.get('products', item.productId);
      if (!p) throw new AppError('err.notFound');
      if (p.removedAt) throw new AppError('err.removed');
      const taken = await take(t, p.id, item.qty, item.batchId || null, 'sale', saleId);
      lines.push({ kind: p.type, productId: p.id, name: productName(p), qty: item.qty, price: p.sellPrice, batches: taken.map(({ batchId, qty }) => ({ batchId, qty })) });
      costs.push(taken);
      if (p.type === 'battery' && p.warrantyMonths) {
        for (let i = 0; i < item.qty; i++) units.push({ p, serial: String(item.serials?.[i] || '').trim() });
      }
    }
    const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
    const discount = discountAmount(draft.discount, subtotal);
    checkDiscount(discount, subtotal, s);
    const trade = (draft.tradeIn || []).filter((i) => i.count > 0);
    if (trade.length && !s.features.tradeIn) throw new AppError('err.featureOff');
    if (trade.some((i) => !TRADE_SIZES.includes(i.size) || !Number.isInteger(i.count))) throw new AppError('err.number');
    const tradeIn = tradeInTotal(trade, s);
    const net = subtotal - discount;
    const total = net - tradeIn;
    if (total < 0) throw new AppError('err.tradeTooMuch');
    const paid = draft.paid === undefined || draft.paid === '' || draft.paid === null ? total : wholeNumber(draft.paid);
    if (paid > total) throw new AppError('err.paidTooMuch');
    const debt = total - paid;
    const customer = await resolveCustomer(t, draft.customer);
    if (debt) {
      if (!s.features.debts) throw new AppError('err.featureOff');
      need('debt');
      if (!customer?.name) throw new AppError('err.debtCustomer');
      await t.add('debtEntries', { customerId: customer.id, kind: 'debt', amount: debt, saleId, userId: user().id });
    }
    const counter = (await t.get('settings', 'counter'))?.next || 1001;
    await t.put('settings', { id: 'counter', next: counter + 1 });
    const at = nowIso();
    for (const u of units) {
      await t.add('warranties', { saleId, productId: u.p.id, name: productName(u.p), serial: u.serial, serialKey: serialKey(u.serial),
        customerId: customer?.id || '', startAt: at, endAt: addMonths(at, u.p.warrantyMonths), months: u.p.warrantyMonths });
    }
    for (const i of trade) await t.add('scrap', { kind: 'in', size: i.size, count: i.count, saleId, amount: tradeInTotal([i], s), userId: user().id });
    await t.add('saleCosts', { id: saleId, kind: 'sale', lines: costs });
    await t.add('sales', { id: saleId, no: counter, lines, subtotal, discount, net, tradeIn,
      tradeItems: trade.map(({ size, count }) => ({ size, count })), total, paid, debt, customerId: customer?.id || '', userId: user().id });
    await log(t, 'sale', { no: counter, total });
    return saleId;
  });
}

const scrapHeld = async (t, size) => (await t.all('scrap')).filter((r) => r.size === size)
  .reduce((a, r) => a + (r.kind === 'in' ? r.count : -r.count), 0);

export async function cancelSale(saleId, reason) {
  need('cancel');
  const why = String(reason || '').trim();
  if (!why) throw new AppError('err.reason');
  return tx(['sales', 'cancellations', 'batches', 'movements', 'warranties', 'claims', 'debtEntries', 'scrap', 'activityLog'], async (t) => {
    const sale = await t.get('sales', saleId);
    if (!sale) throw new AppError('err.notFound');
    if (await t.get('cancellations', saleId)) throw new AppError('err.alreadyCancelled');
    const ws = await t.by('warranties', 'saleId', saleId);
    for (const w of ws) {
      if ((await t.by('claims', 'warrantyId', w.id)).some((c) => c.result === 'replaced')) throw new AppError('err.cancelReplaced');
    }
    for (const line of sale.lines) {
      for (const b of line.batches || []) {
        const batch = await t.get('batches', b.batchId);
        await t.put('batches', { ...batch, qty: batch.qty + b.qty });
        await move(t, batch, b.qty, 'cancel', saleId);
      }
    }
    for (const w of ws) await t.put('warranties', { ...w, cancelled: true });
    let refund = sale.paid;
    let debtReversed = 0;
    if (sale.debt) {
      // Whatever the customer already paid off is money to give back.
      debtReversed = Math.min(sale.debt, Math.max(0, await balanceOf(t, sale.customerId)));
      if (debtReversed) await t.add('debtEntries', { customerId: sale.customerId, kind: 'reversal', amount: -debtReversed, saleId, userId: user().id });
      refund += sale.debt - debtReversed;
    }
    let scrapKept = 0;
    const tradeRows = (await t.all('scrap')).filter((r) => r.saleId === saleId && r.kind === 'in');
    for (const r of tradeRows) {
      // Old batteries still here go back to the customer. If they were sold on, their value is refunded.
      const back = Math.min(r.count, Math.max(0, await scrapHeld(t, r.size)));
      if (back) await t.add('scrap', { kind: 'return', size: r.size, count: back, saleId, amount: 0, userId: user().id });
      scrapKept += r.count - back;
      refund += Math.round(r.amount * (r.count - back) / r.count);
    }
    await t.add('cancellations', { id: saleId, no: sale.no, reason: why, refund, debtReversed, scrapKept, userId: user().id });
    await log(t, 'cancel', { no: sale.no, total: sale.total, reason: why });
    return { refund, debtReversed, scrapKept };
  });
}

const VIEW = ['sales', 'cancellations', 'customers', 'users', 'warranties'];
const decorate = (s, cancel, customers, names) => ({
  ...s, cancel: cancel ? { ...cancel, userName: names.get(cancel.userId) } : null,
  customer: customers.get(s.customerId) || null, userName: names.get(s.userId) || '',
});

// tab: 'all' | 'done' | 'cancelled'
export async function listSales({ query = '', tab = 'all', limit = 100 } = {}) {
  needLogin();
  return read(VIEW, async (t) => {
    const customers = new Map((await t.all('customers')).map((c) => [c.id, c]));
    const names = new Map((await t.all('users')).map((u) => [u.id, u.name]));
    const cancels = new Map((await t.all('cancellations')).map((c) => [c.id, c]));
    const q = norm(query);
    let rows;
    if (q) {
      const ids = new Map();
      for (const c of customers.values()) if (!c.removed && matchCustomer(c, query)) for (const s of await t.by('sales', 'customerId', c.id)) ids.set(s.id, s);
      const sk = serialKey(query);
      if (sk.length >= 3) for (const w of await t.by('warranties', 'serialKey', sk)) { const s = await t.get('sales', w.saleId); if (s) ids.set(s.id, s); }
      const no = onlyDigits(query);
      if (no && no.length < 10) for (const s of await t.by('sales', 'no', Number(no))) ids.set(s.id, s);
      rows = [...ids.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } else if (tab === 'cancelled') {
      rows = [];
      for (const c of await t.latest('cancellations', 'createdAt', limit)) rows.push(await t.get('sales', c.id));
    } else rows = await t.latest('sales', 'createdAt', limit + cancels.size);
    if (tab !== 'all') rows = rows.filter((s) => cancels.has(s.id) === (tab === 'cancelled'));
    return rows.slice(0, limit).map((s) => decorate(s, cancels.get(s.id), customers, names));
  });
}

export async function getSale(id) {
  needLogin();
  return read(VIEW, async (t) => {
    const s = await t.get('sales', id);
    if (!s) throw new AppError('err.notFound');
    const customers = new Map([[s.customerId, s.customerId && await t.get('customers', s.customerId)]]);
    const names = new Map((await t.all('users')).map((u) => [u.id, u.name]));
    return { ...decorate(s, await t.get('cancellations', id), customers, names), warranties: await t.by('warranties', 'saleId', id) };
  });
}

const costOf = (rec) => {
  let sum = 0; let missing = false;
  for (const x of rec?.lines.flat() || []) { if (x.cost === null) missing = true; else sum += x.cost * x.qty; }
  return { sum, missing };
};

export async function saleProfit(id) {
  needOwner();
  return read(['sales', 'saleCosts'], async (t) => {
    const c = costOf(await t.get('saleCosts', id));
    return { cost: c.sum, profit: (await t.get('sales', id)).net - c.sum, missing: c.missing };
  });
}

// A cancelled sale is subtracted on the day it was cancelled, so past days never change.
export async function dayReport(day) {
  needLogin();
  const owner = isOwner();
  const stores = ['sales', 'cancellations', 'claims'].concat(owner ? ['saleCosts', 'debtEntries'] : []);
  return read(stores, async (t) => {
    const [from, to] = dayRange(day);
    const sold = await t.range('sales', 'createdAt', from, to);
    const cancels = await t.range('cancellations', 'createdAt', from, to);
    const claims = await t.range('claims', 'createdAt', from, to);
    const back = [];
    for (const c of cancels) back.push(await t.get('sales', c.id));
    const sum = (l) => l.reduce((a, s) => a + s.net, 0);
    const out = { count: sold.length, cancelled: cancels.length, sales: sum(sold) - sum(back), claims: claims.length };
    if (owner) {
      let profit = out.sales; let missing = 0; let warrantyCost = 0;
      for (const s of sold) { const c = costOf(await t.get('saleCosts', s.id)); profit -= c.sum; if (c.missing) missing++; }
      for (const s of back) profit += costOf(await t.get('saleCosts', s.id)).sum;
      for (const c of claims) if (c.result === 'replaced') warrantyCost += costOf(await t.get('saleCosts', c.id)).sum;
      Object.assign(out, { profit: profit - warrantyCost, missing, warrantyCost,
        owed: (await t.all('debtEntries')).reduce((a, e) => a + e.amount, 0) });
    }
    return out;
  });
}

export async function scrapSummary() {
  needOwner();
  return read(['scrap'], async (t) => {
    const rows = await t.all('scrap');
    return TRADE_SIZES.map((size) => {
      const mine = rows.filter((r) => r.size === size);
      const n = (k) => mine.filter((r) => r.kind === k).reduce((a, r) => a + r.count, 0);
      return { size, held: n('in') - n('return') - n('sold'), sold: n('sold'), earned: mine.filter((r) => r.kind === 'sold').reduce((a, r) => a + r.amount, 0) };
    });
  });
}

export async function sellScrap({ size, count, amount }) {
  needOwner();
  const n = wholeNumber(count); const money = wholeNumber(amount);
  return tx(['scrap', 'activityLog'], async (t) => {
    const held = await scrapHeld(t, size);
    if (!n || n > held) throw new AppError('err.stock', { n: held });
    await t.add('scrap', { kind: 'sold', size, count: n, amount: money, userId: user().id });
    await log(t, 'scrapSold', { qty: n, total: money });
  });
}
