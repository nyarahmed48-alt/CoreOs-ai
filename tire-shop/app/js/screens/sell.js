import { h, fill, page, iqd, ltr, icon, empty, btn, searchBox, dialog, field, text, number, moneyInput, select, toast, errorText, badge } from '../ui/dom.js';
import { t } from '../i18n.js';
import * as stock from '../logic/stock.js';
import { finishSale, discountAmount, checkDiscount, tradeInTotal, getSale } from '../logic/sales.js';
import { getSettings, listServices, getDevice, saveDraft, TRADE_SIZES } from '../logic/settings.js';
import { listCustomers } from '../logic/customers.js';
import { isOwner, can, user } from '../logic/session.js';
import { fmtDate } from '../logic/clock.js';
import { digits, wholeNumber, productName } from '../logic/text.js';
import { scanPanel } from '../ui/scan.js';
import { unknownCode } from './stock.js';
import { plate, specs, flags } from '../ui/product.js';
import { receiptDialog } from './sales.js';

const blank = () => ({ items: [], discount: null, tradeIn: [], paid: null, customer: null });

export async function sellScreen({ refresh, go, scan, params: [preset = ''] }) {
  const s = await getSettings();
  const services = s.features.services ? await listServices() : [];
  const d = (await getDevice(`draft:${user().id}`))?.draft || blank();
  const info = new Map();   // live product data for lines in the cart
  for (const i of d.items) if (i.kind === 'product') info.set(i.productId, await stock.getProduct(i.productId));
  if (!s.features.discounts) d.discount = null;
  if (!s.features.tradeIn) d.tradeIn = [];
  let query = decodeURIComponent(preset); const results = h('div.results'); const cart = h('div.cart');
  // The unfinished sale is stored after each change, so locking or refreshing never loses it.
  const changed = () => { saveDraft(user().id, d).catch(() => {}); drawCart(); };

  const addProduct = async (id) => {
    const p = await stock.getProduct(id); info.set(id, p);
    const line = d.items.find((i) => i.productId === id && !i.batchId);
    const inCart = d.items.filter((i) => i.productId === id).reduce((a, i) => a + i.qty, 0);
    if (inCart >= p.qty) { toast(t('err.stock', { n: p.qty }), true); return 0; }
    if (line) line.qty++; else d.items.push({ kind: 'product', productId: id, qty: 1, serials: [] });
    changed();
    return inCart + 1;
  };
  const addService = (id) => { const l = d.items.find((i) => i.serviceId === id); if (l) l.qty++; else d.items.push({ kind: 'service', serviceId: id, qty: 1 }); changed(); };

  const search = searchBox(t('search.sell'), query, (v) => { query = v; drawResults(); }, { onkeydown: async (e) => {
    if (e.key !== 'Enter') return;     // barcode scanners type the code, then Enter
    e.preventDefault();
    const v = e.target.value; const hit = await stock.findBarcode(v);
    const rows = hit ? [hit] : await stock.listProducts({ query: v });
    if (v && rows.length === 1) { await addProduct(rows[0].id); e.target.value = ''; query = ''; drawResults(); }
  } });

  // Barcode mode: every scan adds one straight to the sale.
  const scanned = async (code) => {
    const p = await stock.findBarcode(code);
    if (!p) return { ok: false, body: unknownCode(code, go) };
    const n = await addProduct(p.id);
    return { ok: n > 0, body: [h('div.scan-item', {}, plate(p), h('strong', {}, ltr(`${p.brand} ${p.model}`)), iqd(p.sellPrice)), h('p', {}, n ? t('scan.added', { n }) : t('err.stock', { n: p.qty }))] };
  };

  async function drawResults() {
    const rows = await stock.listProducts({ query, limit: 60 });
    fill(results, rows.length ? h('ul.rows', {}, rows.map((p) => h('li', {}, h('button.row.product', { type: 'button', disabled: !p.qty, onclick: () => addProduct(p.id) },
      plate(p), h('span.grow', {}, h('strong', {}, ltr(`${p.brand} ${p.model}`)), h('span.specs', {}, specs(p), flags(p))), h('span.end', {}, iqd(p.sellPrice), h('small', {}, t('stock.haveN', { n: p.qty }))), icon('plus')))))
      : empty(t('stock.nothing'), t('sell.nothingHelp')));
  }

  const sums = () => {
    const subtotal = d.items.reduce((a, i) => a + i.qty * (i.kind === 'service' ? services.find((x) => x.id === i.serviceId)?.price || 0 : info.get(i.productId).sellPrice), 0);
    let discount = 0; let problem = '';
    try { discount = discountAmount(d.discount, subtotal); checkDiscount(discount, subtotal, s); } catch (e) { problem = errorText(e); }
    const trade = tradeInTotal(d.tradeIn, s); const total = subtotal - discount - trade;
    if (total < 0) problem ||= t('err.tradeTooMuch');
    return { subtotal, discount, trade, total, problem };
  };

  const stepper = (i) => h('div.stepper', { dir: 'ltr' },
    h('button', { type: 'button', 'aria-label': t('less'), onclick: () => { if (i.qty > 1) i.qty--; else d.items.splice(d.items.indexOf(i), 1); changed(); } }, icon('minus')),
    h('input', { type: 'text', inputmode: 'numeric', value: i.qty, 'aria-label': t('qty'), onchange: (e) => { const n = Number(digits(e.target.value)); if (Number.isInteger(n) && n > 0) i.qty = n; changed(); } }),
    h('button', { type: 'button', 'aria-label': t('more1'), onclick: () => { i.qty++; changed(); } }, icon('plus')));

  function cartLine(i) {
    const remove = h('button.icon-btn', { type: 'button', 'aria-label': t('delete'), onclick: () => { d.items.splice(d.items.indexOf(i), 1); changed(); } }, icon('x'));
    if (i.kind === 'service') {
      const sv = services.find((x) => x.id === i.serviceId);
      if (!sv) return null;
      return h('li.line', {}, h('div.line-top', {}, h('strong.grow', {}, sv.name), remove), h('div.line-top', {}, stepper(i), h('span.grow'), iqd(sv.price * i.qty)));
    }
    const p = info.get(i.productId);
    const open = p.batches.filter((b) => b.qty > 0);
    return h('li.line', {}, h('div.line-top', {}, plate(p), h('strong.grow', {}, ltr(`${p.brand} ${p.model}`)), remove),
      h('div.line-top', {}, stepper(i), h('span.grow'), iqd(p.sellPrice * i.qty)),
      i.qty > p.qty && h('p.form-error', {}, t('err.stock', { n: p.qty })),
      open.length > 1 && select([['', t('batch.oldest')], ...open.map((b) => [b.id, `${b.dot ? `DOT ${b.dot} · ` : ''}${fmtDate(b.receivedAt)} · ${b.qty}`])], i.batchId || '', { 'aria-label': t('batch'), onchange: (e) => { i.batchId = e.target.value; changed(); } }),
      p.type === 'battery' && p.warrantyMonths > 0 && Array.from({ length: Math.min(i.qty, 20) }, (_, n) => text({ dir: 'ltr', placeholder: t('serial.n', { n: n + 1 }), 'aria-label': t('serial.n', { n: n + 1 }), value: i.serials?.[n] || '',
        onchange: (e) => { i.serials = i.serials || []; i.serials[n] = e.target.value; changed(); } })));
  }

  async function discountDialog() {
    const { subtotal } = sums();
    const mode = select([['final', t('disc.final')], ['amount', t('disc.amount')], ['percent', t('disc.percent')]], d.discount?.mode);
    const value = moneyInput({ value: d.discount?.value || '' }); const out = h('p.disc-out');
    const show = () => { try { const off = discountAmount({ mode: mode.value, value: value.value }, subtotal); fill(out, t('disc.result'), ' ', iqd(subtotal - off), off > 0 && [h('br'), t('discount'), ' ', iqd(off)]); } catch (e) { out.textContent = errorText(e); } };
    mode.addEventListener('change', show); value.addEventListener('input', show); show();
    const ok = await dialog({ title: t('disc.title'), submit: t('apply'), body: [h('p', {}, t('subtotal'), ' ', iqd(subtotal)), field(t('disc.how'), mode), field(t('disc.value'), value, isOwner() ? '' : t('disc.limit', { n: s.discountLimit })), out],
      onsubmit: () => { const disc = { mode: mode.value, value: digits(value.value).replace(/\D/g, '') }; checkDiscount(discountAmount(disc, subtotal), subtotal, s); d.discount = disc.value ? disc : null; } });
    if (ok) changed();
  }

  async function tradeDialog() {
    const rows = TRADE_SIZES.map((size) => { const cur = d.tradeIn.find((x) => x.size === size); return { size, count: number({ value: cur?.count || 0 }), value: moneyInput({ value: cur?.value ?? s.tradeIn[size], disabled: !isOwner() }) }; });
    const ok = await dialog({ title: t('tradeIn'), submit: t('apply'), body: [h('p.hint', {}, t(isOwner() ? 'trade.ownerHelp' : 'trade.help')), rows.map((r) => h('div.grid', {}, field(t(`size.${r.size}`), r.count), field(t('trade.each'), r.value)))],
      onsubmit: () => { d.tradeIn = rows.map((r) => ({ size: r.size, count: wholeNumber(r.count.value || 0), ...(isOwner() && wholeNumber(r.value.value || 0) !== s.tradeIn[r.size] ? { value: wholeNumber(r.value.value || 0) } : {}) })).filter((r) => r.count); } });
    if (ok) changed();
  }

  async function customerDialog() {
    const name = text({ value: d.customer?.name || '' }); const phone = text({ dir: 'ltr', inputmode: 'tel', value: d.customer?.phone || '' });
    const found = h('div.found'); let id = d.customer?.id;
    const look = async (q) => { id = undefined; const rows = q.trim().length > 1 ? (await listCustomers(q)).slice(0, 4) : []; fill(found, rows.map((c) => h('button.row', { type: 'button', onclick: () => { id = c.id; name.value = c.name; phone.value = c.phone; fill(found); } }, h('span.grow', {}, c.name), ltr(c.phone)))); };
    name.addEventListener('input', () => look(name.value)); phone.addEventListener('input', () => look(phone.value));
    const ok = await dialog({ title: t('customer'), submit: t('save'), body: [field(t('name'), name), field(t('phone'), phone), found],
      onsubmit: () => { d.customer = name.value.trim() || phone.value.trim() ? { id, name: name.value.trim(), phone: digits(phone.value.trim()) } : null; } });
    if (ok) changed();
  }

  function drawCart() {
    if (!d.items.length) { fill(cart, h('h2', {}, t('sell.cart')), empty(t('sell.empty'), t('sell.emptyHelp'))); return; }
    const m = sums();
    const partial = d.paid !== null;
    const paid = moneyInput({ value: partial ? d.paid : '', 'aria-label': t('paid'), oninput: (e) => { d.paid = digits(e.target.value).replace(/\D/g, ''); left(); }, onchange: changed });
    const rest = h('p.rest'); const left = () => { const n = m.total - Number(d.paid || 0); fill(rest, n < 0 ? t('err.paidTooMuch') : [t('debt.left'), ' ', iqd(n)]); };
    if (partial) left();
    const needsWarranty = d.items.some((i) => i.kind === 'product' && info.get(i.productId).type === 'battery' && info.get(i.productId).warrantyMonths > 0);
    const noSerial = needsWarranty && d.items.some((i) => info.get(i.productId)?.type === 'battery' && Array.from({ length: i.qty }).some((_, n) => !i.serials?.[n]?.trim()));
    fill(cart, h('div.line-top', {}, h('h2.grow', {}, t('sell.cart')), btn(t('sell.clear'), () => { Object.assign(d, blank()); changed(); }, { kind: 'quiet' })),
      h('div.chips.tools', {},
        s.features.discounts && can('discount') && btn(t('disc.short'), discountDialog, { ic: 'tag', kind: d.discount ? 'on' : '' }),
        s.features.tradeIn && btn(t('trade.short'), tradeDialog, { ic: 'swap', kind: d.tradeIn.length ? 'on' : '' }),
        btn(d.customer ? d.customer.name || d.customer.phone : t('customer'), customerDialog, { ic: 'user', kind: d.customer ? 'on' : '' })),
      h('ul.lines', {}, d.items.map(cartLine)),
      (noSerial || (needsWarranty && !d.customer?.phone)) && h('p.warning', {}, icon('warn'), h('span', {}, t('warranty.warn'))),
      h('div.cart-foot', {}, h('div.sum', {},
        (m.discount > 0 || m.trade > 0) && h('p', {}, h('span', {}, t('subtotal')), iqd(m.subtotal)),
        m.discount > 0 && h('p', {}, h('span', {}, t('discount')), iqd(-m.discount)),
        m.trade > 0 && h('p', {}, h('span', {}, t('tradeIn')), iqd(-m.trade)),
        h('p.total', {}, h('span', {}, t('total')), iqd(m.total))),
      s.features.debts && can('debt') && h('div.pay', {}, h('div.tabs', {}, [['full', false], ['part', true]].map(([k, v]) => h('button', { type: 'button', 'aria-pressed': String(partial === v), onclick: () => { d.paid = v ? '' : null; changed(); if (v) cart.querySelector('.pay input')?.focus(); } }, t(`pay.${k}`)))), partial && [paid, rest]),
      m.problem && h('p.form-error', { role: 'alert' }, m.problem),
      btn(t('sell.finish'), async () => {
        const id = await finishSale({ ...d, paid: d.paid === null ? null : d.paid || 0 });
        Object.assign(d, blank()); await saveDraft(user().id, d);
        toast(t('sell.done'));
        await receiptDialog(await getSale(id));
        refresh();
      }, { kind: 'primary big', ic: 'check', disabled: !!m.problem })));
  }
  const samples = scan && s.demo ? (await stock.listProducts()).filter((p) => p.barcode && p.qty).map((p) => p.barcode) : [];
  if (!scan) await drawResults();
  drawCart();
  setTimeout(() => { if (!scan && matchMedia('(hover:hover)').matches) search.focus(); }, 0);
  return h('section.sell', {}, h('div.pick', {}, h('h1.sr', {}, t('nav.sell')), h('div.mode', {}, [['sell', 'scan.search', !scan], ['scan', 'scan.mode', scan]].map(([to, key, on]) => btn(t(key), () => { if (!on) go(to); }, { ic: to === 'scan' ? 'barcode' : 'search', kind: on ? 'on' : '', 'aria-pressed': String(!!on) }))),
    scan ? scanPanel({ onscan: scanned, samples }) : search, services.length > 0 && h('div.chips', {}, services.map((x) => btn(x.name, () => addService(x.id), { ic: 'plus' }))), !scan && results), cart);
}
