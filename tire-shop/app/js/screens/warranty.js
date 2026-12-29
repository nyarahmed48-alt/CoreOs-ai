import { h, fill, page, ltr, empty, btn, searchBox, dialog, field, text, select, badge, toast } from '../ui/dom.js';
import { t } from '../i18n.js';
import { findWarranties, addClaim } from '../logic/warranty.js';
import { listProducts } from '../logic/stock.js';
import { getSettings } from '../logic/settings.js';
import { fmtDate } from '../logic/clock.js';
import { productName } from '../logic/text.js';

const KIND = { valid: 'good', expired: 'bad', cancelled: 'bad', replaced: 'warn' };
let query = '';
export async function warrantyScreen({ refresh }) {
  const list = h('div');
  const claim = async (w) => {
    const [stock, s] = [(await listProducts({ type: 'battery' })).filter((p) => p.qty), await getSettings()];
    const result = select(['replaced', 'repaired', 'refused'].map((r) => [r, t(`claim.${r}`)])); const note = text(); const serial = text({ dir: 'ltr' });
    const product = select(stock.length ? stock.map((p) => [p.id, `${productName(p)} · ${p.qty}`]) : [['', t('stock.none')]], stock.some((p) => p.id === w.productId) ? w.productId : undefined, { dir: 'ltr' });
    const swap = h('div', {}, field(t('claim.with'), product), field(t('claim.newSerial'), serial), h('p.hint', {}, t(s.replacementWarranty === 'new' ? 'claim.newWarranty' : 'claim.keepWarranty')));
    result.addEventListener('change', () => { swap.hidden = result.value !== 'replaced'; });
    if (await dialog({ title: t('claim.new'), submit: t('save'), body: [h('p', {}, ltr(w.name)), field(t('claim.result'), result), swap, field(t('note'), note)],
      onsubmit: () => addClaim({ warrantyId: w.id, result: result.value, note: note.value, productId: product.value || undefined, serial: serial.value }) })) { toast(t('saved')); refresh(); }
  };
  const draw = async () => {
    const rows = await findWarranties(query);
    fill(list, rows.length ? h('div.cards', {}, rows.map((w) => h('article.panel.w', { class: KIND[w.status] },
      h('div.line-top', {}, h('strong.grow', {}, ltr(w.name)), badge(t(`w.${w.status}`), KIND[w.status])),
      h('dl', {}, [[t('serial'), w.serial ? ltr(w.serial) : t('notRecorded')], [t('customer'), w.customer?.name || t('notRecorded')], [t('phone'), w.customer?.phone ? ltr(w.customer.phone) : t('notRecorded')], [t('w.start'), ltr(fmtDate(w.startAt))], [t('warranty.until'), ltr(fmtDate(w.endAt))]].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))),
      w.claims.length > 0 && h('div.claims', {}, h('b', {}, t('claims.before')), w.claims.map((c) => h('p', {}, ltr(fmtDate(c.createdAt)), ' ', t(`claim.${c.result}`), c.note && ` - ${c.note}`))),
      h('div.chips', {}, ['valid', 'expired'].includes(w.status) && btn(t('claim.new'), () => claim(w)), h('a.btn', { href: `#/sale/${w.saleId}` }, t('sale.title', { n: w.saleNo }))))))
      : empty(t('w.none'), t('w.noneHelp')));
  };
  await draw();
  return page(t('nav.warranty'), null, searchBox(t('search.warranty'), query, (v) => { query = v; draw(); }), list);
}
