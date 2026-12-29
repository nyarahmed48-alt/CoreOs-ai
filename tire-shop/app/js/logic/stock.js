import { read, tx } from '../storage/storage.js';
import { need, needOwner, needLogin, log, user } from './session.js';
import { AppError, digits, matchProduct, wholeNumber, norm } from './text.js';
import { now, dotDate, addMonths, nowIso } from './clock.js';
import { DEFAULTS } from './settings.js';

const oldestFirst = (a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.createdAt.localeCompare(b.createdAt);

// Old stock: tires by DOT, batteries by the date they arrived.
export function isOld(product, batch, s) {
  if (!batch.qty) return false;
  const start = product.type === 'tire' ? (batch.dot ? dotDate(batch.dot) : Date.parse(batch.receivedAt)) : Date.parse(batch.receivedAt);
  return Date.parse(addMonths(start, product.type === 'tire' ? s.tireMonths : s.batteryMonths)) < now();
}

export async function listProducts({ query = '', type = '', only = '', removed = false, limit = 200 } = {}) {
  needLogin();
  return read(['products', 'batches', 'settings'], async (t) => {
    const s = { ...DEFAULTS, ...await t.get('settings', 'shop') };
    const byProduct = Map.groupBy ? Map.groupBy(await t.all('batches'), (b) => b.productId) : group(await t.all('batches'));
    const out = [];
    for (const p of await t.all('products')) {
      if (!!p.removedAt !== removed || (type && p.type !== type) || !matchProduct(p, query)) continue;
      const batches = byProduct.get(p.id) || [];
      const qty = batches.reduce((a, b) => a + b.qty, 0);
      const row = { ...p, qty, low: qty <= p.minStock, old: s.features.oldStock && batches.some((b) => isOld(p, b, s)) };
      if ((only === 'low' && !row.low) || (only === 'old' && !row.old)) continue;
      out.push(row);
    }
    const key = (p) => (p.type === 'tire' ? `0${p.rim}${p.width}${p.profile}` : `1${String(p.ah).padStart(4, '0')}`) + p.brand;
    return out.sort((a, b) => key(a).localeCompare(key(b))).slice(0, limit);
  });
}
function group(rows) {
  const m = new Map();
  for (const r of rows) m.set(r.productId, [...(m.get(r.productId) || []), r]);
  return m;
}

export async function findBarcode(code) {
  const c = norm(code);
  if (c.length < 4) return null;
  return (await listProducts({ limit: Infinity })).find((p) => p.barcode && norm(p.barcode) === c) || null;
}

export async function getProduct(id) {
  needLogin();
  return read(['products', 'batches', 'movements', 'users', 'settings'], async (t) => {
    const product = await t.get('products', id);
    if (!product) throw new AppError('err.notFound');
    const s = { ...DEFAULTS, ...await t.get('settings', 'shop') };
    const names = Object.fromEntries((await t.all('users')).map((u) => [u.id, u.name]));
    const batches = (await t.by('batches', 'productId', id)).sort(oldestFirst)
      .map((b) => ({ ...b, old: s.features.oldStock && isOld(product, b, s) }));
    const movements = (await t.by('movements', 'productId', id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((m) => ({ ...m, userName: names[m.userId] }));
    return { ...product, qty: batches.reduce((a, b) => a + b.qty, 0), batches, movements };
  });
}

export async function saveProduct(input) {
  needOwner();
  const text = (k, must = true) => {
    const v = digits(input[k] ?? '').trim();
    if (must && !v) throw new AppError('err.fill');
    return v;
  };
  const rec = {
    type: input.type, brand: text('brand'), model: text('model', false), barcode: text('barcode', false), shelf: text('shelf', false),
    sellPrice: wholeNumber(input.sellPrice), minStock: wholeNumber(input.minStock || 0),
  };
  if (rec.type === 'tire') {
    for (const k of ['width', 'profile', 'rim']) rec[k] = wholeNumber(input[k], 'err.size');
    if (rec.width < 100 || rec.width > 500 || rec.profile > 100 || rec.rim < 8 || rec.rim > 30) throw new AppError('err.size');
    rec.loadIndex = text('loadIndex', false); rec.speed = text('speed', false).toUpperCase();
  } else if (rec.type === 'battery') {
    for (const k of ['ah', 'cca', 'voltage', 'warrantyMonths']) rec[k] = wholeNumber(input[k] || 0);
    if (!rec.ah) throw new AppError('err.fill');
    rec.terminal = input.terminal === 'left' ? 'left' : 'right';
  } else throw new AppError('err.fill');
  return tx(['products', 'activityLog'], async (t) => {
    if (rec.barcode && (await t.all('products')).some((p) => p.barcode === rec.barcode && !p.removedAt && p.id !== input.id)) throw new AppError('err.barcode');
    const old = input.id ? await t.get('products', input.id) : null;
    const out = old ? await t.put('products', { ...old, ...rec }) : await t.add('products', rec);
    if (!old) await log(t, 'productAdd', { productId: out.id });
    else if (old.sellPrice !== rec.sellPrice) await log(t, 'price', { productId: out.id, from: old.sellPrice, to: rec.sellPrice });
    else await log(t, 'productEdit', { productId: out.id });
    return out.id;
  });
}

// Removing hides an item and keeps its record: old sales, receipts and warranties still point to it.
export async function removeProduct(id) {
  needOwner();
  return tx(['products', 'activityLog'], async (t) => {
    const p = await t.get('products', id);
    if (!p) throw new AppError('err.notFound');
    if (p.removedAt) return;
    await t.put('products', { ...p, removedAt: nowIso() });
    await log(t, 'productRemove', { productId: id });
  });
}
export async function restoreProduct(id) {
  needOwner();
  return tx(['products', 'activityLog'], async (t) => {
    const p = await t.get('products', id);
    if (!p) throw new AppError('err.notFound');
    if (!p.removedAt) return;
    if (p.barcode && (await t.all('products')).some((x) => x.barcode === p.barcode && !x.removedAt)) throw new AppError('err.barcode');
    await t.put('products', { ...p, removedAt: null });
    await log(t, 'productRestore', { productId: id });
  });
}

// A worker may add stock without a cost. The owner then sees it under "cost missing".
export async function receive({ productId, qty, dot = '', cost, reason = 'delivery' }) {
  need('stock');
  const n = wholeNumber(qty);
  if (!n) throw new AppError('err.number');
  const hasCost = cost !== undefined && cost !== '';
  if (hasCost) needOwner();
  const unitCost = hasCost ? wholeNumber(cost) : null;
  const d = digits(dot).trim();
  return tx(['products', 'batches', 'batchCosts', 'movements', 'activityLog'], async (t) => {
    const p = await t.get('products', productId);
    if (!p) throw new AppError('err.notFound');
    if (p.removedAt) throw new AppError('err.removed');
    if (p.type === 'tire' && d && !/^(0[1-9]|[1-4]\d|5[0-3])\d\d$/.test(d)) throw new AppError('err.dot');
    if (d && p.type === 'tire' && dotDate(d) > now()) throw new AppError('err.dot');
    const b = await t.add('batches', { productId, qty: n, received: n, dot: p.type === 'tire' ? d : '', receivedAt: nowIso() });
    await t.add('batchCosts', { id: b.id, cost: unitCost });
    await move(t, b, n, reason);
    await log(t, 'stockIn', { productId, qty: n });
    return b.id;
  });
}

// Every quantity change goes through here, so quantity always equals the sum of movements.
export const move = (t, batch, qty, reason, refId = null, note = '') => t.add('movements', {
  batchId: batch.id, productId: batch.productId, qty, reason, refId, note, userId: user()?.id || null,
});

export async function adjust({ batchId, qty, reason, note = '' }) {
  need('stock');
  if (!['damaged', 'lost', 'count', 'returned'].includes(reason)) throw new AppError('err.reason');
  if (!Number.isInteger(qty) || !qty) throw new AppError('err.number');
  return tx(['batches', 'movements', 'activityLog'], async (t) => {
    const b = await t.get('batches', batchId);
    if (!b) throw new AppError('err.notFound');
    if (b.qty + qty < 0) throw new AppError('err.stock', { n: b.qty });
    await t.put('batches', { ...b, qty: b.qty + qty });
    await move(t, b, qty, reason, null, String(note).trim());
    await log(t, 'stockFix', { productId: b.productId, qty, reason });
  });
}

// Takes `qty` from the chosen batch, or from the oldest ones. Returns what was taken, with cost.
export async function take(t, productId, qty, batchId, reason, refId) {
  let batches = (await t.by('batches', 'productId', productId)).filter((b) => b.qty > 0).sort(oldestFirst);
  if (batchId) batches = batches.filter((b) => b.id === batchId);
  const have = batches.reduce((a, b) => a + b.qty, 0);
  if (have < qty) throw new AppError('err.stock', { n: have });
  const taken = [];
  let left = qty;
  for (const b of batches) {
    if (!left) break;
    const n = Math.min(left, b.qty);
    await t.put('batches', { ...b, qty: b.qty - n });
    await move(t, b, -n, reason, refId);
    taken.push({ batchId: b.id, qty: n, cost: (await t.get('batchCosts', b.id))?.cost ?? null });
    left -= n;
  }
  return taken;
}

export async function batchCosts(productId) {
  needOwner();
  return read(['batches', 'batchCosts'], async (t) => {
    const out = {};
    for (const b of await t.by('batches', 'productId', productId)) out[b.id] = (await t.get('batchCosts', b.id))?.cost ?? null;
    return out;
  });
}

export async function missingCosts() {
  needOwner();
  return read(['batches', 'batchCosts', 'products'], async (t) => {
    const out = [];
    for (const c of await t.all('batchCosts')) {
      if (c.cost !== null) continue;
      const batch = await t.get('batches', c.id);
      const product = await t.get('products', batch.productId);
      if (!product.removedAt) out.push({ batch, product });
    }
    return out;
  });
}

// Fills a missing cost once, and completes the profit of sales already made from that batch.
export async function fillCost(batchId, cost) {
  needOwner();
  const c = wholeNumber(cost);
  return tx(['batches', 'batchCosts', 'movements', 'saleCosts', 'activityLog'], async (t) => {
    const rec = await t.get('batchCosts', batchId);
    if (!rec || rec.cost !== null) throw new AppError('err.costSet');
    await t.put('batchCosts', { ...rec, cost: c });
    const refs = new Set((await t.by('movements', 'batchId', batchId)).map((m) => m.refId).filter(Boolean));
    for (const id of refs) {
      const sc = await t.get('saleCosts', id);
      if (!sc) continue;
      await t.put('saleCosts', { ...sc, lines: sc.lines.map((l) => l.map((x) => (x.batchId === batchId && x.cost === null ? { ...x, cost: c } : x))) });
    }
    await log(t, 'costFill', { productId: (await t.get('batches', batchId)).productId });
  });
}
