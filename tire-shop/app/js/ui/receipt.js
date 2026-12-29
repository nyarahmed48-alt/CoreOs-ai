import { h, ltr, iqd } from './dom.js';
import { t } from '../i18n.js';
import { fmtDate, fmtDateTime } from '../logic/clock.js';

const row = (label, value, cls = '') => h('div.r-row', { class: cls }, h('span', {}, label), h('span', {}, value));

export function receipt(sale, s) {
  return h('article.receipt', {},
    h('header', {}, h('h2', {}, s.shopName), s.shopAddress && h('p', {}, s.shopAddress), s.shopPhone && h('p', {}, ltr(s.shopPhone)),
      s.demo && h('p.r-demo', {}, t('receipt.demo'))),
    sale.cancel && h('p.r-stamp', {}, t('sales.cancelled')),
    row(t('receipt.no'), ltr(sale.no)), row(t('date'), ltr(fmtDateTime(sale.createdAt))), row(t('receipt.seller'), sale.userName),
    sale.customer?.name && row(t('customer'), sale.customer.name), sale.customer?.phone && row(t('phone'), ltr(sale.customer.phone)),
    h('table', {}, h('thead', {}, h('tr', {}, [t('item'), t('qty'), t('total')].map((x) => h('th', {}, x)))),
      h('tbody', {}, sale.lines.map((l) => h('tr', {},
        h('td', {}, l.kind === 'service' ? l.name : ltr(l.name), l.qty > 1 && h('small', {}, ltr(`${l.qty} × ${l.price.toLocaleString('en-US')}`))),
        h('td', {}, ltr(l.qty)), h('td', {}, ltr((l.price * l.qty).toLocaleString('en-US'))))))),
    (sale.discount > 0 || sale.tradeIn > 0) && row(t('subtotal'), iqd(sale.subtotal)),
    sale.discount > 0 && row(t('discount'), iqd(-sale.discount)),
    sale.tradeIn > 0 && row(t('tradeIn'), iqd(-sale.tradeIn)),
    row(t('total'), iqd(sale.total), 'r-total'),
    sale.debt > 0 && [row(t('paid'), iqd(sale.paid)), row(t('debt.left'), iqd(sale.debt))],
    sale.cancel && row(t('refund'), iqd(sale.cancel.refund)),
    sale.warranties?.filter((w) => !w.replaces && !w.cancelled).map((w) => h('div.r-warranty', {}, h('strong', {}, t('warranty')), ' ', ltr(w.name),
      w.serial && row(t('serial'), ltr(w.serial)), row(t('warranty.until'), ltr(fmtDate(w.endAt))))),
    s.receiptNote && h('footer', {}, s.receiptNote));
}

// Prints only the receipt. The page size is measured, so an 80 mm roll is not wasted.
const sheet = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
export function printReceipt(sale, s, paper) {
  document.querySelector('#print')?.remove();
  const root = h('div', { id: 'print', class: paper === '80' ? 'p80' : 'pa4' }, receipt(sale, s));
  document.body.append(root);
  const mm = Math.ceil(root.offsetHeight / 96 * 25.4) + 8;
  sheet.replaceSync(paper === '80' ? `@page{size:80mm ${Math.max(mm, 80)}mm;margin:0}` : '@page{size:A4;margin:18mm}');
  window.print();
}
