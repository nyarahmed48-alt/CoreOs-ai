import { h, fill, page, iqd, ltr, empty, btn, searchBox, dialog, field, text, moneyInput, toast } from '../ui/dom.js';
import { t } from '../i18n.js';
import * as c from '../logic/customers.js';
import { isOwner, can } from '../logic/session.js';
import { fmtDateTime } from '../logic/clock.js';

let query = '';
export async function debtsScreen({ refresh }) {
  const list = h('div');
  const draw = async () => {
    const rows = await c.listCustomers(query);
    fill(list, rows.length ? h('ul.rows.panel', {}, rows.map((x) => h('li', {}, h('a.row', { href: `#/customer/${x.id}` }, h('span.grow', {}, h('strong', {}, x.name || t('noName')), h('small', {}, ltr(x.phone || ''))),
      x.balance > 0 ? iqd(x.balance, 'bad') : h('span.muted', {}, t('debt.none')))))) : empty(t('debts.empty'), t('debts.emptyHelp')));
  };
  await draw();
  const opening = async () => {
    const name = text(); const phone = text({ dir: 'ltr', inputmode: 'tel' }); const amount = moneyInput();
    if (await dialog({ title: t('debt.opening'), submit: t('save'), body: [h('p.hint', {}, t('debt.openingHelp')), field(t('name'), name), field(t('phone'), phone), field(t('amount'), amount)], onsubmit: () => c.openingBalance({ name: name.value, phone: phone.value, amount: amount.value }) })) { toast(t('saved')); refresh(); }
  };
  return page(t('nav.debts'), isOwner() && btn(t('debt.opening'), opening, { ic: 'plus' }), searchBox(t('search.customer'), query, (v) => { query = v; draw(); }), list);
}

export async function customerScreen({ params: [id], refresh, go }) {
  const x = await c.getCustomer(id);
  const pay = async () => {
    const amount = moneyInput();
    if (await dialog({ title: t('debt.pay'), submit: t('save'), body: [h('p', {}, t('debt.left'), ' ', iqd(x.balance)), field(t('amount'), amount)], onsubmit: () => c.payDebt(id, amount.value) })) { toast(t('saved')); refresh(); }
  };
  const remove = async () => { if (await dialog({ title: t('customer.remove'), danger: true, submit: t('customer.remove'), body: h('p', {}, t('customer.removeHelp')), onsubmit: () => c.removeDetails(id) })) go('debts'); };
  return page(x.name || t('noName'), [can('debt') && x.balance > 0 && btn(t('debt.pay'), pay, { kind: 'primary', ic: 'plus' }), isOwner() && !x.removed && btn(t('customer.remove'), remove, { kind: 'quiet' }), btn(t('back'), () => go('debts'))],
    h('div.figs', {}, h('div.fig', {}, h('span', {}, t('debt.left')), h('strong', {}, iqd(x.balance)), x.phone && h('small', {}, ltr(x.phone)))),
    h('section.panel', {}, h('h2', {}, t('history')), x.entries.length ? h('ul.rows', {}, x.entries.map((e) => h('li.row', {}, h('span.grow', {}, e.saleId ? h('a', { href: `#/sale/${e.saleId}` }, t(`entry.${e.kind}`)) : t(`entry.${e.kind}`), h('small.meta', {}, ltr(fmtDateTime(e.createdAt)), h('span', {}, e.userName))), iqd(e.amount, e.amount > 0 ? 'bad' : 'good'))))
      : empty(t('debt.none'), t('debts.emptyHelp'))));
}
