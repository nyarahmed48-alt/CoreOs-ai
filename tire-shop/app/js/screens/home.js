import { h, iqd, ltr, icon, empty, btn, searchBox } from '../ui/dom.js';
import { t } from '../i18n.js';
import { dayReport } from '../logic/sales.js';
import { listProducts, missingCosts } from '../logic/stock.js';
import { backupStatus } from '../logic/backup.js';
import { getSettings } from '../logic/settings.js';
import { isOwner } from '../logic/session.js';
import { fmtDateTime } from '../logic/clock.js';
import { plate, rack } from '../ui/product.js';
import { costDialog } from './stock.js';

const fig = (label, value, note, href) => h(href ? 'a.fig' : 'div.fig', { href }, h('span', {}, label), h('strong', {}, value), note && h('small', {}, note));

export async function homeScreen({ go, refresh }) {
  const owner = isOwner();
  const [r, low, old, b, s, missing] = [await dayReport(), await listProducts({ only: 'low' }), await listProducts({ only: 'old' }), await backupStatus(), await getSettings(), owner ? await missingCosts() : []];
  const find = searchBox(t('search.sell'), '', () => {}, { onkeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) go(`sell/${encodeURIComponent(e.target.value.trim())}`); } });
  return h('section.page', {},
    h('div.finder', {}, h('h1', {}, t('home.ask')), h('div.finder-row', {}, find, btn(t('home.newSale'), () => go(find.value.trim() ? `sell/${encodeURIComponent(find.value.trim())}` : 'sell'), { kind: 'primary', ic: 'cart' }), btn(t('scan.mode'), () => go('scan'), { ic: 'barcode' }))),
    rack(await listProducts({ limit: Infinity })),
    h('div.figs', {},
      fig(t('home.today'), iqd(r.sales), `${t('home.count', { n: r.count })}${r.cancelled ? `، ${t('home.cancelled', { n: r.cancelled })}` : ''}`, '#/sales'),
      owner && fig(t('home.profit'), iqd(r.profit), r.missing ? t('home.profitMissing', { n: r.missing }) : r.warrantyCost ? t('home.warrantyCost', { n: r.warrantyCost.toLocaleString('en-US') }) : ''),
      owner && s.features.debts && fig(t('home.owed'), iqd(r.owed), '', '#/debts'),
      fig(t('home.claims'), ltr(r.claims), '', '#/warranty')),
    h('a.backup-line', { href: '#/backup', class: b.level }, icon('save'), h('strong', {}, t(`backup.${b.level}`)),
      h('span', {}, b.last ? [t('backup.last'), ' ', ltr(fmtDateTime(b.last))] : t('backup.never'))),
    h('div.columns', {},
      h('section.panel', {}, h('h2', {}, t('home.low')),
        low.length ? h('ul.rows', {}, low.slice(0, 8).map((p) => h('li', {}, h('a.row', { href: `#/product/${p.id}` }, plate(p), h('span.grow', {}, ltr(`${p.brand} ${p.model}`)), h('b.qty', { class: p.qty ? 'warn' : 'bad' }, ltr(p.qty)), h('small', {}, t('home.min', { n: p.minStock }))))))
          : empty(t('home.lowNone'), t('home.lowNoneHelp'))),
      (missing.length > 0 || old.length > 0) && h('div', {},
        missing.length > 0 && h('section.panel', {}, h('h2', {}, t('cost.missing')), h('p.hint', {}, t('cost.missingHelp')),
          h('ul.rows', {}, missing.map(({ batch, product }) => h('li.row', {}, plate(product), h('span.grow', {}, ltr(`${product.brand} ${product.model}`), h('small', {}, t('stock.received', { n: batch.received }))), btn(t('cost.enter'), async () => { if (await costDialog(batch.id, product)) refresh(); }))))),
        old.length > 0 && h('section.panel', {}, h('h2', {}, t('home.old')), h('ul.rows', {}, old.slice(0, 6).map((p) => h('li', {}, h('a.row', { href: `#/product/${p.id}` }, plate(p), h('span.grow', {}, ltr(`${p.brand} ${p.model}`)), h('b.qty', {}, ltr(p.qty)))))))))); 
}
