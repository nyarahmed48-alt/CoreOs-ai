import { open } from './storage/storage.js';
import { DEMO_DB, isEmpty, seedDemo } from './logic/demo.js';
import { getDevice, setDevice, getSettings } from './logic/settings.js';
import { user, needLogin, needOwner } from './logic/session.js';
import { logout } from './logic/auth.js';
import { backupStatus } from './logic/backup.js';
import { t, setLang } from './i18n.js';
import { h, fill, icon, btn, closeDialogs, errorText, toast, empty } from './ui/dom.js';
import { host, here, visit } from './ui/host.js';
import { saveBackup } from './ui/backup.js';
import { loginScreen } from './screens/login.js';
import { homeScreen } from './screens/home.js';
import { sellScreen } from './screens/sell.js';
import { stockScreen, productScreen } from './screens/stock.js';
import { salesScreen, saleScreen } from './screens/sales.js';
import { debtsScreen, customerScreen } from './screens/debts.js';
import { warrantyScreen } from './screens/warranty.js';
import * as more from './screens/more.js';

const SCREENS = { home: homeScreen, sell: sellScreen, scan: (c) => sellScreen({ ...c, params: [], scan: true }), stock: stockScreen, product: productScreen, sales: salesScreen, sale: saleScreen, debts: debtsScreen, customer: customerScreen, warranty: warrantyScreen,
  more: more.moreScreen, backup: more.backupScreen, settings: more.settingsScreen, workers: more.workersScreen, scrap: more.scrapScreen, log: more.logScreen, privacy: more.privacyScreen };
const NAV = [['home', 'home'], ['sell', 'cart'], ['stock', 'box'], ['sales', 'receipt'], ['debts', 'book'], ['warranty', 'shield'], ['more', 'more']];
const OWNER_ONLY = ['settings', 'workers', 'scrap', 'log'];
const PARENT = { scan: 'sell', product: 'stock', sale: 'sales', customer: 'debts', backup: 'more', settings: 'more', workers: 'more', scrap: 'more', log: 'more', privacy: 'more' };

const root = document.querySelector('#app');
let ui = { lang: 'ar', theme: 'light' };
let lockMs = 5 * 60000; let lastTouch = Date.now(); let content; let drawing = 0; let waiting = null;

const applyUi = () => { setLang(ui.lang); document.documentElement.dataset.theme = ui.theme; };
const saveUi = async (patch) => { ui = { ...ui, ...patch }; applyUi(); await setDevice('ui', ui); await render(); };
const go = (path) => { if (here() === `#/${path}`) draw(); else visit(`#/${path}`); };
const ctx = { go, refresh: (shell) => (shell ? render() : draw()), changeLang: (lang) => saveUi({ lang }), changeTheme: (theme) => saveUi({ theme }), relogin: () => lock() };

async function lock() { logout(); closeDialogs(); document.querySelector('#print')?.remove(); await render(); }

async function draw() {
  if (!user()) return;
  const [name, ...params] = here().replace(/^#\//, '').split('/');
  const key = SCREENS[name] ? name : 'home';
  const mine = ++drawing;
  root.querySelectorAll('.nav a').forEach((a) => { if (a.dataset.nav === (PARENT[key] || key)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  let node;
  try { needLogin(); if (OWNER_ONLY.includes(key)) needOwner(); node = await SCREENS[key]({ ...ctx, params, theme: ui.theme }); } catch (e) { node = empty(errorText(e), t('err.goHome'), btn(t('nav.home'), () => go('home'))); }
  if (mine !== drawing || !user()) return;
  const same = content.dataset.at === here(); const top = scrollY;
  fill(content, node); content.dataset.at = here(); scrollTo(0, same ? top : 0);
}

async function render() {
  if (!user()) { fill(root, await loginScreen({ onlogin: afterLogin, changeLang: ctx.changeLang })); return; }
  const s = await getSettings(); lockMs = s.lockMinutes * 60000;
  content = h('main.content', { id: 'content' });
  fill(root, h('div.shell', {},
    h('header.top', {}, h('strong', {}, s.shopName), s.demo && h('span.demo-tag', {}, t('demo.tag')), h('span.grow'), h('span.who', {}, icon('user'), user().name), btn(t('lock'), lock, { ic: 'lock', kind: 'quiet lock' })),
    h('nav.nav', { 'aria-label': t('menu') }, NAV.filter(([n]) => n !== 'debts' || s.features.debts).map(([n, ic]) => h('a', { href: `#/${n}`, 'data-nav': n }, icon(ic), h('span', {}, t(`nav.${n}`))))), content));
  showUpdate();
  await draw();
}

async function afterLogin() {
  lastTouch = Date.now();
  await render();
  autoBackup();
}

// A web app cannot back up while closed, so a due backup is saved as soon as someone logs in.
let backing = false;
async function autoBackup() {
  if (!user() || backing || document.querySelector('dialog')) return;
  backing = true;
  try { if ((await backupStatus()).due) { await saveBackup({ auto: true }); await draw(); } } catch (e) { toast(errorText(e), true); } finally { backing = false; }
}

function showUpdate() {
  if (!waiting || !user() || root.querySelector('.update')) return;
  root.querySelector('.top')?.after(h('div.update', {}, h('span', {}, t('update.ready')), btn(t('update.now'), () => waiting.postMessage('activate'))));
}

async function offline() {
  if (!host.offline || !('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  const reg = await navigator.serviceWorker.register('sw.js');
  const watch = (w) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && had) { waiting = w; showUpdate(); } });
  if (reg.waiting && had) waiting = reg.waiting;
  watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg.installing));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
}

async function start() {
  await open(DEMO_DB);
  applyUi();
  if (await isEmpty()) { fill(root, h('p.loading', { role: 'status' }, t('demo.loading'))); await seedDemo(); }
  if (!await getDevice('info')) await setDevice('info', { name: `${navigator.userAgentData?.platform || navigator.platform || 'Web'} ${screen.width}x${screen.height}` });
  ui = { ...ui, ...await getDevice('ui') }; applyUi();
  navigator.storage?.persist?.().catch(() => {});
  await render();
  offline().then(showUpdate, () => {});
  addEventListener('hashchange', draw);
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { lastTouch = Date.now(); }, { capture: true, passive: true });
  setInterval(() => { if (user() && Date.now() - lastTouch > lockMs) lock(); }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && user() && Date.now() - lastTouch > lockMs) lock(); });
  setInterval(autoBackup, 30 * 60000);
}
start().catch((e) => { console.error(e); applyUi(); fill(root, empty(t('err.start'), t('err.startHelp'))); });
