import { h, fill, page, iqd, ltr, icon, empty, btn, tabs, searchBox, dialog, field, text, number, moneyInput, select, badge, toast, closeDialogs } from '../ui/dom.js';
import { t } from '../i18n.js';
import * as stock from '../logic/stock.js';
import { isOwner, can } from '../logic/session.js';
import { fmtDate, fmtDateTime } from '../logic/clock.js';
import { plate, specs, flags } from '../ui/product.js';
import { scanPanel } from '../ui/scan.js';
import { getSettings } from '../logic/settings.js';
import { productName, wholeNumber } from '../logic/text.js';

const state = { query: '', type: '', only: '' };

async function removeDialog(p) {
  const { qty } = await stock.getProduct(p.id);
  const ok = await dialog({ title: t('stock.remove'), submit: t('stock.remove'), danger: true, body: [h('p', {}, h('strong', {}, ltr(productName(p)))), qty > 0 && h('p.warning', {}, icon('warn'), h('span', {}, t('stock.removeQty', { n: qty }))), h('p', {}, t('stock.removeAsk'))],
    onsubmit: () => stock.removeProduct(p.id) });
  if (ok) toast(t('stock.removedDone'));
  return ok;
}

// Shown when a scanned code belongs to no item. The owner can add it right away.
export const unknownCode = (code, go) => [h('strong', {}, t('scan.unknown'), ' ', ltr(code)),
  isOwner() ? btn(t('scan.new'), async () => { const id = await productDialog(null, { barcode: code }); if (id) { closeDialogs(); go(`product/${id}`); } }, { ic: 'plus' }) : h('p', {}, t('scan.askOwner'))];

async function scanDialog(go) {
  const s = await getSettings();
  const samples = s.demo ? (await stock.listProducts()).filter((p) => p.barcode).map((p) => p.barcode) : [];
  return dialog({ title: t('scan.title'), body: scanPanel({ samples, onscan: async (code) => {
    const p = await stock.findBarcode(code);
    if (!p) return { ok: false, body: unknownCode(code, go) };
    closeDialogs(); go(`product/${p.id}`); return { ok: true, body: ltr(productName(p)) };
  } }) });
}

export async function stockScreen({ go }) {
  const list = h('div.parts');
  const bar = h('div.filters');
  const draw = async () => {
    fill(bar, tabs([['', t('all')], ['tire', t('tires')], ['battery', t('batteries')]], state.type, (v) => { state.type = v; draw(); }),
      tabs([['', t('all')], ['low', t('stock.low')], ['old', t('stock.old')], ...(isOwner() ? [['removed', t('stock.removed')]] : [])], state.only, (v) => { state.only = v; draw(); }));
    const removed = state.only === 'removed' && isOwner();
    const rows = await stock.listProducts({ ...state, only: state.only === 'removed' ? '' : state.only, removed, limit: 400 });
    const row = (p) => h('li.with-act', {}, h('a.row.product', { href: `#/product/${p.id}` }, plate(p),
      h('span.grow', {}, h('strong', {}, ltr(`${p.brand} ${p.model}`)), h('span.specs', {}, specs(p))), h('span.flags', {}, flags(p)), iqd(p.sellPrice), h('b.qty', { class: p.qty ? (p.low ? 'warn' : '') : 'bad' }, ltr(p.qty))),
    removed ? btn(t('stock.restore'), async () => { await stock.restoreProduct(p.id); toast(t('saved')); await draw(); })
      : isOwner() && h('button.icon-btn', { type: 'button', 'aria-label': `${t('stock.remove')}: ${productName(p)}`, title: t('stock.remove'), onclick: async () => { if (await removeDialog(p)) await draw(); } }, icon('trash')));
    const part = (type) => {
      const own = rows.filter((p) => p.type === type);
      return own.length > 0 && h('section', {}, h('h2.part-head', {}, icon(type), t(type === 'tire' ? 'tires' : 'batteries'), h('small', {}, t('stock.count', { k: own.length, n: own.reduce((a, p) => a + p.qty, 0) }))), h('ul.rows.panel', {}, own.map(row)));
    };
    fill(list, rows.length ? [part('tire'), part('battery')] : empty(t('stock.nothing'), t('stock.nothingHelp')));
  };
  await draw();
  return page(t('nav.stock'), [btn(t('scan.title'), () => scanDialog(go), { ic: 'barcode' }), isOwner() && btn(t('stock.add'), async () => { const id = await productDialog(); if (id) go(`product/${id}`); }, { kind: 'primary', ic: 'plus' })],
    searchBox(t('search.product'), state.query, (v) => { state.query = v; draw(); }), bar, list);
}

export async function productDialog(p, preset = {}) {
  const type = select([['tire', t('tire')], ['battery', t('battery')]], p?.type, { disabled: !!p });
  const f = {}; const box = h('div.grid');
  const draw = () => {
    const v = (k, d = '') => p?.[k] ?? f[k]?.value ?? preset[k] ?? d;
    const mk = (k, make, d) => (f[k] = make({ value: v(k, d) }));
    const L = (k, el) => field(t(`p.${k}`), el);
    const common = [L('brand', mk('brand', (x) => text({ dir: 'ltr', ...x }))), L('model', mk('model', (x) => text({ dir: 'ltr', ...x })))];
    const tire = () => [L('width', mk('width', number)), L('profile', mk('profile', number)), L('rim', mk('rim', number)), L('loadIndex', mk('loadIndex', number)), L('speed', mk('speed', (x) => text({ dir: 'ltr', ...x })))];
    const bat = () => [L('ah', mk('ah', number)), L('cca', mk('cca', number)), L('voltage', mk('voltage', number, 12)),
      L('terminal', (f.terminal = select([['right', t('terminal.right')], ['left', t('terminal.left')]], p?.terminal))), L('warrantyMonths', mk('warrantyMonths', number, 12))];
    fill(box, common, type.value === 'tire' ? tire() : bat(), L('sellPrice', mk('sellPrice', moneyInput)), L('minStock', mk('minStock', number, 2)),
      L('shelf', mk('shelf', (x) => text({ dir: 'ltr', ...x }))), L('barcode', mk('barcode', (x) => text({ dir: 'ltr', ...x }))));
  };
  type.addEventListener('change', draw); draw();
  return dialog({ title: p ? t('stock.edit') : t('stock.add'), wide: true, submit: t('save'), body: [field(t('p.type'), type), box],
    onsubmit: () => stock.saveProduct({ id: p?.id, type: type.value, ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])) }) });
}

export async function costDialog(batchId, p) {
  const cost = moneyInput();
  return dialog({ title: t('cost.enter'), submit: t('save'), body: [h('p', {}, ltr(productName(p))), field(t('cost.unit'), cost, t('cost.once'))], onsubmit: () => stock.fillCost(batchId, cost.value) });
}

async function receiveDialog(p) {
  const qty = number(); const dot = number({ maxlength: 4, placeholder: '3526' }); const cost = moneyInput();
  return dialog({ title: t('stock.in'), submit: t('save'), body: [h('p', {}, ltr(productName(p))), field(t('qty'), qty), p.type === 'tire' && field(t('dot'), dot, t('dot.help')),
    isOwner() ? field(t('cost.unit'), cost, t('cost.optional')) : h('p.hint', {}, t('cost.workerNote'))],
  onsubmit: () => stock.receive({ productId: p.id, qty: qty.value, dot: dot.value, cost: isOwner() ? cost.value : undefined }) });
}

async function adjustDialog(p) {
  const batch = select(p.batches.map((b) => [b.id, `${fmtDate(b.receivedAt)}${b.dot ? ` · DOT ${b.dot}` : ''} · ${b.qty}`]), undefined, { dir: 'ltr' });
  const dir = select([['-', t('fix.out')], ['+', t('fix.in')]]); const qty = number();
  const reason = select(['damaged', 'lost', 'count', 'returned'].map((r) => [r, t(`reason.${r}`)])); const note = text();
  return dialog({ title: t('stock.fix'), submit: t('save'), body: [field(t('batch'), batch), field(t('fix.what'), dir), field(t('qty'), qty), field(t('reason'), reason), field(t('note'), note)],
    onsubmit: () => stock.adjust({ batchId: batch.value, qty: (dir.value === '-' ? -1 : 1) * wholeNumber(qty.value), reason: reason.value, note: note.value }) });
}

export async function productScreen({ params: [id], refresh, go }) {
  const p = await stock.getProduct(id);
  const costs = isOwner() ? await stock.batchCosts(id) : null;
  const after = (fn) => async () => { if (await fn()) { toast(t('saved')); refresh(); } };
  return page([plate(p), ' ', ltr(`${p.brand} ${p.model}`)], p.removedAt ? [isOwner() && btn(t('stock.restore'), async () => { await stock.restoreProduct(id); toast(t('saved')); refresh(); }, { kind: 'primary' }), btn(t('back'), () => go('stock'))] : [
    can('stock') && btn(t('stock.in'), after(() => receiveDialog(p)), { kind: 'primary', ic: 'plus' }),
    can('stock') && p.batches.length > 0 && btn(t('stock.fix'), after(() => adjustDialog(p)), { ic: 'swap' }),
    isOwner() && btn(t('edit'), after(() => productDialog(p))), isOwner() && btn(t('stock.remove'), async () => { if (await removeDialog(p)) go('stock'); }, { kind: 'danger', ic: 'trash' }), btn(t('back'), () => go('stock'))],
  p.removedAt && h('p.notice.bad', {}, t('stock.removedNote')),
  h('div.figs', {}, h('div.fig', {}, h('span', {}, t('stock.have')), h('strong', {}, ltr(p.qty)), h('small', {}, t('home.min', { n: p.minStock }))),
    h('div.fig', {}, h('span', {}, t('p.sellPrice')), h('strong', {}, iqd(p.sellPrice)), h('small.specs', {}, specs(p), p.barcode && h('span.code', {}, icon('barcode'), ltr(p.barcode))))),
  h('section.panel', {}, h('h2', {}, t('batches')), p.batches.length ? h('div.scroll', {}, h('table.data', {},
    h('thead', {}, h('tr', {}, h('th', {}, t('date')), p.type === 'tire' && h('th', {}, t('dot')), h('th', {}, t('stock.left')), costs && h('th', {}, t('cost.unit')), h('th', {}))),
    h('tbody', {}, p.batches.map((b) => h('tr', {}, h('td', {}, ltr(fmtDate(b.receivedAt))), p.type === 'tire' && h('td', {}, b.dot ? ltr(`${b.dot.slice(0, 2)}/20${b.dot.slice(2)}`) : '-'),
      h('td', {}, ltr(`${b.qty} / ${b.received}`)), costs && h('td', {}, costs[b.id] === null ? btn(t('cost.enter'), after(() => costDialog(b.id, p))) : iqd(costs[b.id])), h('td', {}, b.old && badge(t('stock.old'), 'warn')))))))
    : empty(t('batches.none'), t('batches.noneHelp'))),
  h('section.panel', {}, h('h2', {}, t('movements')), h('ul.rows', {}, p.movements.slice(0, 50).map((m) => h('li.row', {}, h('b.qty', { class: m.qty < 0 ? 'bad' : 'good' }, ltr(m.qty > 0 ? `+${m.qty}` : m.qty)),
    h('span.grow', {}, t(`reason.${m.reason}`), m.note && h('small', {}, m.note)), h('small', {}, m.userName), h('small', {}, ltr(fmtDateTime(m.createdAt))))))));
}
