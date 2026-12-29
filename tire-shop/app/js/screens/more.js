import { h, page, iqd, ltr, icon, empty, btn, tabs, dialog, field, text, number, moneyInput, select, check, badge, toast } from '../ui/dom.js';
import { t, LANGS, getLang } from '../i18n.js';
import * as set from '../logic/settings.js';
import * as auth from '../logic/auth.js';
import * as bak from '../logic/backup.js';
import { scrapSummary, sellScrap } from '../logic/sales.js';
import { listCustomers } from '../logic/customers.js';
import { isOwner, PERMS } from '../logic/session.js';
import { fmtDateTime } from '../logic/clock.js';
import { saveBackup, shareBackup, canShare, download } from '../ui/backup.js';
import { clearAll, DEMO } from '../logic/demo.js';

const link = (href, label, help, ic) => h('a.row.menu', { href: `#/${href}` }, icon(ic), h('span.grow', {}, h('strong', {}, label), h('small', {}, help)));
const reset = async () => { if (await dialog({ title: t('demo.reset'), danger: true, submit: t('demo.reset'), body: h('p', {}, t('demo.resetHelp')), onsubmit: clearAll })) location.reload(); };

export async function moreScreen({ changeLang, changeTheme, theme }) {
  const o = isOwner();
  return page(t('nav.more'), null,
    h('div.panel', {}, field(t('language'), h('div', {}, tabs(LANGS, getLang(), changeLang))), field(t('theme'), h('div', {}, tabs([['light', t('theme.light')], ['dark', t('theme.dark')]], theme, changeTheme)))),
    h('nav.rows.panel', {}, link('backup', t('backup'), t('more.backup'), 'save'), o && link('settings', t('settings'), t('more.settings'), 'tag'), o && link('workers', t('workers'), t('more.workers'), 'user'),
      o && link('scrap', t('scrap'), t('more.scrap'), 'swap'), o && link('log', t('log'), t('more.log'), 'book'), link('privacy', t('privacy'), t('more.privacy'), 'shield')),
    o && btn(t('demo.reset'), reset, { kind: 'quiet' }));
}

export async function backupScreen({ refresh, relogin }) {
  const b = await bak.backupStatus();
  const o = isOwner();
  const setPass = async () => {
    const a = h('input', { type: 'password', autocomplete: 'new-password', dir: 'ltr' }); const c = h('input', { type: 'password', autocomplete: 'new-password', dir: 'ltr' });
    if (await dialog({ title: t('backup.password'), submit: t('save'), body: [h('p.warning', {}, icon('warn'), h('span', {}, t('backup.passWarn'))), field(t('backup.password'), a), field(t('backup.again'), c)], onsubmit: () => bak.setPassword(a.value, c.value) })) toast(t('saved'));
  };
  const restore = async () => {
    const file = h('input', { type: 'file' }); const pass = h('input', { type: 'password', autocomplete: 'off', dir: 'ltr' }); let opened;
    const ok = await dialog({ title: t('restore'), submit: t('restore.check'), body: [h('p', {}, t('restore.pick')), field(t('restore.file'), file), field(t('backup.password'), pass)],
      onsubmit: async () => { opened = await bak.openBackup(file.files[0] ? await file.files[0].text() : '', pass.value); } });
    if (!ok) return;
    const p = opened.preview;
    const sure = await dialog({ title: t('restore.preview'), danger: true, submit: t('restore.do'), body: [
      h('dl.preview', {}, [[t('shop.name'), p.shopName], [t('date'), ltr(fmtDateTime(p.savedAt))], [t('device'), ltr(p.device || '-')], [t('restore.products'), ltr(p.products)], [t('nav.sales'), ltr(p.sales)], [t('restore.customers'), ltr(p.customers)]].map(([a, v]) => h('div', {}, h('dt', {}, a), h('dd', {}, v)))),
      h('p.warning', {}, icon('warn'), h('span', {}, t('restore.replace'))), p.deviceNewer && h('p.warning', {}, icon('warn'), h('span', {}, t('restore.newer')))],
    onsubmit: async () => { await bak.makeBackup({ safety: true, deliver: download }); await bak.restore(opened); } });
    if (sure) { await dialog({ title: t('restore.done'), body: h('p', {}, t('restore.doneHelp')) }); relogin(); }
  };
  return page(t('backup'), null,
    h('div.backup-line', { class: b.level }, icon('save'), h('strong', {}, t(`backup.${b.level}`)), h('span', {}, b.last ? [t('backup.last'), ' ', ltr(fmtDateTime(b.last))] : t('backup.never')), b.last && !b.confirmed && btn(t('backup.checkYes'), async () => { await bak.confirmBackup(); refresh(); })),
    h('section.panel', {}, h('p', {}, t('backup.explain')), h('div.chips', {}, btn(t('backup.save'), async () => { await saveBackup(); refresh(); }, { kind: 'primary big', ic: 'save' }), canShare() && btn(t('backup.share'), async () => { await shareBackup(); refresh(); }, { kind: 'big', ic: 'share' })), h('p.hint', {}, t('backup.offDevice'))),
    o && h('section.panel', {}, h('h2', {}, t('backup.auto')), h('p', {}, t('backup.autoHelp')), tabs([1, 2, 3].map((n) => [n, t(`days.${n}`)]), b.days, async (n) => { await set.saveSettings({ backupDays: n }); refresh(); }),
      h('p.hint', {}, t('backup.demoPass'), ' ', ltr(DEMO.password)), btn(t('backup.password'), setPass, { ic: 'lock' })),
    o && h('section.panel', {}, h('h2', {}, t('restore')), h('p', {}, t('restore.help')), btn(t('restore'), restore, { kind: 'danger' })));
}

export async function settingsScreen({ refresh, go }) {
  const s = await set.getSettings(); const services = await set.listServices();
  const toggle = (f) => check(h('span', {}, h('strong', {}, t(`f.${f}`)), h('small', {}, t(`f.${f}.help`))), s.features[f], async (e) => {
    const box = e.target;
    if (f === 'debts' && !box.checked) {
      const owed = (await listCustomers()).reduce((a, c) => a + c.balance, 0);
      if (owed > 0 && !await dialog({ title: t('f.debts'), danger: true, submit: t('f.hide'), body: h('p', {}, t('f.debtsWarn'), ' ', iqd(owed)) })) { box.checked = true; return; }
    }
    await set.saveSettings({ features: { [f]: box.checked } }); toast(t('saved')); refresh(true);
  });
  const F = { shopName: text({ value: s.shopName }), shopPhone: text({ dir: 'ltr', value: s.shopPhone }), shopAddress: text({ value: s.shopAddress }), receiptNote: text({ value: s.receiptNote }), discountLimit: number({ value: s.discountLimit }), tireMonths: number({ value: s.tireMonths }), batteryMonths: number({ value: s.batteryMonths }), lockMinutes: number({ value: s.lockMinutes }) };
  const trade = Object.fromEntries(set.TRADE_SIZES.map((k) => [k, moneyInput({ value: s.tradeIn[k] })]));
  const rw = select([['remaining', t('rw.remaining')], ['new', t('rw.new')]], s.replacementWarranty); const paper = select([['80', t('print.80')], ['a4', t('print.a4')]], s.receiptPaper);
  const vals = (o) => Object.fromEntries(Object.entries(o).map(([k, el]) => [k, el.value]));
  const service = async (x) => { const name = text({ value: x?.name || '' }); const price = moneyInput({ value: x?.price ?? '' }); if (await dialog({ title: t('service'), submit: t('save'), body: [field(t('name'), name), field(t('price'), price)], onsubmit: () => set.saveService({ id: x?.id, name: name.value, price: price.value }) })) refresh(); };
  return page(t('settings'), [btn(t('save'), async () => { await set.saveSettings({ ...vals(F), tradeIn: vals(trade), replacementWarranty: rw.value, receiptPaper: paper.value }); toast(t('saved')); refresh(true); }, { kind: 'primary', ic: 'check' }), btn(t('back'), () => go('more'))],
    h('section.panel', {}, h('h2', {}, t('features')), h('p.hint', {}, t('features.help')), set.FEATURES.map(toggle)),
    h('section.panel', {}, h('h2', {}, t('shop')), h('div.grid', {}, field(t('shop.name'), F.shopName), field(t('phone'), F.shopPhone), field(t('shop.address'), F.shopAddress), field(t('receipt.note'), F.receiptNote), field(t('receipt.paper'), paper))),
    h('section.panel', {}, h('h2', {}, t('rules')), h('div.grid', {}, field(t('set.limit'), F.discountLimit, t('set.limitHelp')), field(t('rw'), rw), field(t('set.tireMonths'), F.tireMonths), field(t('set.batteryMonths'), F.batteryMonths), field(t('set.lock'), F.lockMinutes))),
    s.features.tradeIn && h('section.panel', {}, h('h2', {}, t('trade.prices')), h('div.grid', {}, set.TRADE_SIZES.map((k) => field(t(`size.${k}`), trade[k])))),
    s.features.services && h('section.panel', {}, h('h2', {}, t('f.services')), h('ul.rows', {}, services.map((x) => h('li', {}, h('button.row', { type: 'button', onclick: () => service(x) }, h('span.grow', {}, x.name), iqd(x.price))))), btn(t('service.add'), () => service(), { ic: 'plus' })));
}

export async function workersScreen({ refresh, go }) {
  const rows = await auth.listWorkers();
  const edit = async (w) => {
    const name = text({ value: w?.name || '' }); const pin = number({ maxlength: 6 }); const boxes = PERMS.map((p) => check(t(`perm.${p}`), !!w?.perms?.[p])); const on = check(t('worker.active'), w ? w.active : true);
    if (await dialog({ title: w ? t('edit') : t('worker.add'), submit: t('save'), body: [field(t('name'), name), field(w ? t('worker.newPin') : t('pin'), pin, t(w ? 'worker.pinKeep' : 'pin.help')), h('h3', {}, t('worker.can')), boxes, w && on],
      onsubmit: () => auth.saveWorker({ id: w?.id, name: name.value, pin: pin.value || undefined, active: on.querySelector('input').checked, perms: Object.fromEntries(PERMS.map((p, i) => [p, boxes[i].querySelector('input').checked])) }) })) { toast(t('saved')); refresh(); }
  };
  return page(t('workers'), [btn(t('worker.add'), () => edit(), { kind: 'primary', ic: 'plus' }), btn(t('back'), () => go('more'))],
    h('ul.rows.panel', {}, rows.map((w) => h('li.row', {}, icon('user'), h('span.grow', {}, h('strong', {}, w.name), h('small', {}, w.role === 'owner' ? t('role.owner') : PERMS.filter((p) => w.perms[p]).map((p) => t(`perm.${p}`)).join('، ') || t('perm.none'))), !w.active && badge(t('worker.off'), 'bad'),
      h('span.end', {}, h('small', {}, t('home.today')), iqd(w.today)), h('span.end', {}, h('small', {}, t('worker.month')), iqd(w.month)), w.role !== 'owner' && btn(t('edit'), () => edit(w))))));
}

export async function scrapScreen({ refresh, go }) {
  const rows = await scrapSummary();
  const sell = async (r) => { const count = number({ value: r.held }); const amount = moneyInput(); if (await dialog({ title: t('scrap.sell'), submit: t('save'), body: [field(t('qty'), count), field(t('scrap.amount'), amount)], onsubmit: () => sellScrap({ size: r.size, count: count.value, amount: amount.value }) })) { toast(t('saved')); refresh(); } };
  return page(t('scrap'), btn(t('back'), () => go('more')), h('ul.rows.panel', {}, rows.map((r) => h('li.row', {}, h('strong.grow', {}, t(`size.${r.size}`)), h('span.end', {}, h('small', {}, t('scrap.held')), h('b.qty', {}, ltr(r.held))), h('span.end', {}, h('small', {}, t('scrap.sold')), ltr(r.sold)), iqd(r.earned), r.held > 0 && btn(t('scrap.sell'), () => sell(r))))));
}

export async function logScreen({ go }) {
  const rows = await auth.readLog();
  const detail = (d) => [d.no && `#${d.no}`, d.qty !== undefined && d.qty, d.from !== undefined && `${d.from.toLocaleString('en-US')} → ${d.to.toLocaleString('en-US')}`, (d.total ?? d.amount) !== undefined && (d.total ?? d.amount).toLocaleString('en-US')].filter((x) => x !== false && x !== undefined && x !== null).join('  ');
  return page(t('log'), btn(t('back'), () => go('more')), h('p.hint', {}, t('log.help')), h('ul.rows.panel', {}, rows.map((r) => h('li.row', {}, h('span.grow', {}, h('strong', {}, t(`log.${r.action}`)), h('small', {}, r.userName)), ltr(detail(r.detail)), h('small', {}, ltr(fmtDateTime(r.createdAt)))))));
}

export const privacyScreen = async ({ go }) => page(t('privacy'), btn(t('back'), () => go('more')), h('section.panel.prose', {}, [1, 2, 3, 4, 5].map((n) => h('p', {}, t(`privacy.${n}`)))));
