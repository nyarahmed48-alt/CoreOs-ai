import { h, fill, page, iqd, ltr, icon, empty, btn, tabs, searchBox, dialog, field, text, select, badge, toast } from '../ui/dom.js';
import { host } from '../ui/host.js';
import { t } from '../i18n.js';
import { listSales, getSale, cancelSale, saleProfit } from '../logic/sales.js';
import { getSettings } from '../logic/settings.js';
import { isOwner, can } from '../logic/session.js';
import { fmtDateTime } from '../logic/clock.js';
import { receipt, printReceipt } from '../ui/receipt.js';

const state = { query: '', tab: 'done' };

export async function salesScreen() {
  const list = h('div'); const bar = h('div.filters');
  const draw = async () => {
    fill(bar, tabs([['done', t('sales.done')], ['cancelled', t('sales.cancelled')], ['all', t('all')]], state.tab, (v) => { state.tab = v; draw(); }));
    const rows = await listSales(state);
    fill(list, rows.length ? h('ul.rows.panel', {}, rows.map((s) => h('li', {}, h('a.row', { href: `#/sale/${s.id}`, class: s.cancel ? 'gone' : '' }, h('b.no', {}, ltr(s.no)),
      h('span.grow', {}, h('strong', {}, s.lines.map((l, i) => [i ? '، ' : '', l.kind === 'service' ? l.name : ltr(l.name), l.qty > 1 && [' ', ltr(`(${l.qty})`)]])),
        h('small.meta', {}, ltr(fmtDateTime(s.createdAt)), h('span', {}, s.userName), s.customer?.name && h('span', {}, s.customer.name)), s.cancel && h('small.why', {}, t('reason'), ': ', s.cancel.reason)),
      s.cancel ? badge(t('sales.cancelled'), 'bad') : s.debt > 0 && badge(t('debt'), 'warn'), iqd(s.total)))))
      : empty(t(state.tab === 'cancelled' ? 'sales.noneCancelled' : 'sales.none'), t(state.tab === 'cancelled' ? 'sales.noneCancelledHelp' : 'sales.noneHelp')));
  };
  await draw();
  return page(t('nav.sales'), null, searchBox(t('search.sales'), state.query, (v) => { state.query = v; draw(); }), bar, list);
}

const printButtons = (sale, s) => s.features.receipts && (host.print ? [
  btn(t('print.80'), () => printReceipt(sale, s, '80'), { ic: 'print', kind: s.receiptPaper === '80' ? 'primary' : '' }),
  btn(t('print.a4'), () => printReceipt(sale, s, 'a4'), { ic: 'print', kind: s.receiptPaper === 'a4' ? 'primary' : '' })] : h('p.hint', {}, t('print.installed')));

export async function receiptDialog(sale) {
  const s = await getSettings();
  if (!s.features.receipts) return;
  await dialog({ title: t('receipt'), body: [h('div.chips', {}, printButtons(sale, s)), receipt(sale, s)] });
}

export async function saleScreen({ params: [id], refresh, go }) {
  const [sale, s] = [await getSale(id), await getSettings()];
  const profit = isOwner() ? await saleProfit(id) : null;
  const cancel = async () => {
    const quick = select([['', t('cancel.other')], ...['changed', 'wrong', 'defect'].map((k) => [t(`cancel.${k}`), t(`cancel.${k}`)])], t('cancel.changed')); const note = text();
    let r;
    const ok = await dialog({ title: t('cancel.title', { n: sale.no }), danger: true, submit: t('cancel.do'), body: [h('p', {}, t('cancel.help')), field(t('reason'), quick), field(t('note'), note)],
      onsubmit: async () => { r = await cancelSale(id, [quick.value, note.value.trim()].filter(Boolean).join(' - ')); } });
    if (!ok) return;
    await dialog({ title: t('cancel.done'), body: [h('p', {}, t('refund.due')), h('p.big-number', {}, iqd(r.refund)), r.debtReversed > 0 && h('p', {}, t('cancel.debt'), ' ', iqd(r.debtReversed)), r.scrapKept > 0 && h('p.warning', {}, icon('warn'), h('span', {}, t('cancel.scrap')))] });
    refresh();
  };
  return page(t('sale.title', { n: sale.no }), [printButtons(sale, s), !sale.cancel && can('cancel') && btn(t('cancel.button'), cancel, { kind: 'danger', ic: 'x' }), btn(t('back'), () => go('sales'))],
    sale.cancel && h('div.notice.bad', {}, h('strong', {}, t('sales.cancelled')), h('span.meta', {}, ltr(fmtDateTime(sale.cancel.createdAt)), h('span', {}, sale.cancel.userName), h('span', {}, sale.cancel.reason)), h('span', {}, t('refund'), ' ', iqd(sale.cancel.refund))),
    h('div.columns', {}, h('div.paper', {}, receipt(sale, s)),
      profit && h('div', {}, h('div.fig', {}, h('span', {}, t('home.profit')), h('strong', {}, iqd(profit.profit)), h('small', {}, profit.missing ? t('cost.missing') : [t('cost'), ' ', iqd(profit.cost)])))));
}
