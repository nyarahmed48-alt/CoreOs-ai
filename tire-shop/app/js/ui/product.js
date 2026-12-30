import { h, ltr, badge, icon } from './dom.js';
import { t } from '../i18n.js';
import { sizeText } from '../logic/text.js';

// New tires carry painted stripes on the tread so staff can find them on the rack.
// Each rim size has its own stripe colour everywhere in the app.
export const rimClass = (rim) => `rim-${Math.min(19, Math.max(14, rim))}`;

// The number people ask for first: tire size, or battery Ah with the red post on the positive side.
export const plate = (p) => (p.type === 'tire'
  ? h('span.plate.tire', { class: rimClass(p.rim) }, ltr(sizeText(p)))
  : h('span.plate.battery', { class: `pos-${p.terminal}`, dir: 'ltr', title: t(`terminal.${p.terminal}`) }, ltr(`${p.ah}Ah`)));
export const specs = (p) => (p.type === 'tire'
  ? [p.loadIndex || p.speed ? ltr(`${p.loadIndex}${p.speed}`) : '', p.shelf && h('span', {}, t('shelf'), ' ', ltr(p.shelf))]
  : [ltr(`${p.cca} CCA`), ltr(`${p.voltage}V`), t(`terminal.${p.terminal}`)]).filter(Boolean).map((x) => h('span', {}, x));
export const flags = (p) => [p.qty === 0 ? badge(t('stock.none'), 'bad') : p.low && badge(t('stock.low'), 'warn'), p.old && badge(t('stock.old'), 'warn')];

// Sizes in stock: tires with one column per rim, then batteries.
export function rack(products, perColumn = 5) {
  const cols = new Map();
  for (const p of products) {
    if (!p.qty) continue;
    const col = p.type === 'tire' ? p.rim : 'battery';
    const key = p.type === 'tire' ? sizeText(p) : `${p.ah}Ah`;
    if (!cols.has(col)) cols.set(col, new Map());
    const cells = cols.get(col); const cell = cells.get(key) || { key, qty: 0, low: true };
    cell.qty += p.qty; cell.low = cell.low && p.low; cells.set(key, cell);
  }
  const bay = (c) => {
    const cells = [...cols.get(c).values()].sort((a, b) => b.qty - a.qty).slice(0, perColumn).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
    return h('div.bay', { class: c === 'battery' ? 'bay-battery' : rimClass(c) }, h('h3', {}, c === 'battery' ? t('rack.amp') : t('rack.rim', { n: c })),
      cells.map((x) => h('a.cell', { href: `#/sell/${encodeURIComponent(x.key)}` }, ltr(c === 'battery' ? x.key : x.key.replace(/R\d+$/, '')), h('b', { class: x.low ? 'low' : '' }, t('rack.have', { n: x.qty })))));
  };
  const part = (type, keys) => {
    if (!keys.length) return null;
    const el = h('section.rack-part', { class: type }, h('h2', {}, icon(type), t(type === 'tire' ? 'tires' : 'batteries')), h('p.hint', {}, t(`rack.${type}Help`)), h('div.bays', {}, keys.map(bay)));
    el.style.flexGrow = keys.length;
    return el;
  };
  return h('div.rack', {}, part('tire', [...cols.keys()].filter((c) => c !== 'battery').sort((a, b) => a - b)), part('battery', cols.has('battery') ? ['battery'] : []));
}
