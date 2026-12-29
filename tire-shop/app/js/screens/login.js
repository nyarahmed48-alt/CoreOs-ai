import { h, fill, icon, errorText, ltr, tabs } from '../ui/dom.js';
import { t, LANGS, getLang } from '../i18n.js';
import { loginList, login } from '../logic/auth.js';
import { getSettings } from '../logic/settings.js';
import { DEMO } from '../logic/demo.js';
import { digits } from '../logic/text.js';

export async function loginScreen({ onlogin, changeLang }) {
  const [users, s] = [await loginList(), await getSettings()];
  let who = users[0]; let pin = '';
  const people = h('div.people'); const dots = h('div.dots', { 'aria-hidden': 'true' }); const msg = h('p.form-error', { role: 'alert' });
  const input = h('input.pin', { type: 'password', inputmode: 'none', maxlength: 6, autocomplete: 'off', 'aria-label': t('pin'), dir: 'ltr',
    oninput: () => { pin = digits(input.value).replace(/\D/g, '').slice(0, 6); draw(); if (pin.length === 6) go(); } });
  let busy = false;
  const draw = () => {
    fill(people, users.map((u) => h('button', { type: 'button', 'aria-pressed': String(u === who), onclick: () => { who = u; pin = ''; msg.textContent = ''; draw(); input.focus(); } },
      icon('user'), h('span', {}, u.name), h('small', {}, t(`role.${u.role}`)))));
    fill(dots, Array.from({ length: 6 }, (_, i) => h('i', { class: i < pin.length ? 'on' : '' })));
    input.value = pin;
  };
  const go = async () => {
    if (busy) return;
    busy = true; pad.classList.add('busy'); msg.textContent = t('login.checking');
    try { await login(who.id, pin); await onlogin(); } catch (e) { msg.textContent = errorText(e); pin = ''; draw(); } finally { busy = false; pad.classList.remove('busy'); input.focus(); }
  };
  const press = (k) => { if (busy) return; pin = k === 'x' ? pin.slice(0, -1) : (pin + k).slice(0, 6); msg.textContent = ''; draw(); if (pin.length === 6) go(); };
  const pad = h('div.pad', { dir: 'ltr' }, [...'123456789', '', '0', 'x'].map((k) => (k === '' ? h('span') : h('button', { type: 'button', 'aria-label': k === 'x' ? t('delete') : k, onclick: () => press(k) }, k === 'x' ? icon('x') : k))));
  draw();
  setTimeout(() => input.focus(), 50);
  return h('main.login', {},
    h('div.login-side', {}, h('p.demo-tag', {}, t('demo.tag')), h('h1', {}, s.shopName || t('app.name')), h('p', {}, t('login.choose')), people,
      s.demo && h('div.demo-pins', {}, h('strong', {}, t('demo.pins')), h('p', {}, t('role.owner'), ' ', ltr(DEMO.ownerPin)), h('p', {}, t('role.worker'), ' ', ltr(DEMO.workerPin))),
      tabs(LANGS, getLang(), changeLang)),
    h('div.login-pin', {}, h('h2', {}, t('login.enter')), dots, input, msg, pad));
}
