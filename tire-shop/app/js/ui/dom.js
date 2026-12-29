import { t } from '../i18n.js';
import { AppError, digits, money } from '../logic/text.js';

// Builds elements. Text always becomes a text node, so typed text can never run as HTML.
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) { for (const k of kids.flat(9)) if (k !== null && k !== undefined && k !== false && k !== '') el.append(k); }
export const fill = (el, ...kids) => { el.replaceChildren(); add(el, kids); return el; };

// Left-to-right text inside a right-to-left page: sizes, phones, serials, amounts.
export const ltr = (s, cls = '') => h('bdi', { dir: 'ltr', class: cls }, String(s));
export const iqd = (n, cls = '') => h('span.money', { class: cls }, ltr(money(n)), h('small', {}, t('iqd')));

const PATHS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', cart: 'M3 4h3l2 11h10l2-8H7M9 20h.01M17 20h.01', box: 'M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', book: 'M5 4h12a2 2 0 012 2v14H7a2 2 0 01-2-2zM9 9h6M9 13h4', shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4',
  more: 'M4 6h16M4 12h16M4 18h16', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', x: 'M6 6l12 12M18 6L6 18', check: 'M5 13l4 4L19 7',
  print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z', save: 'M12 4v11M7 11l5 5 5-5M5 20h14', share: 'M12 15V4M8 8l4-4 4 4M6 12v8h12v-8', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01', barcode: 'M3 6v12M6 6v12M9 6v12M13 6v12M16 6v12M18 6v12M21 6v12', camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7',
  tire: 'M12 3a9 9 0 100 18 9 9 0 000-18M12 8a4 4 0 100 8 4 4 0 000-8M12 3v5M12 16v5M3 12h5M16 12h5', battery: 'M3 8h18v11H3zM6 8V5h3v3M15 8V5h3v3M6 13h4M14 13h4M16 11v4', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14M16 16l5 5', tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01', swap: 'M4 8h13l-3-3M20 16H7l3 3', user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4-6 8-6s7 2 8 6',
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', PATHS[name]); svg.append(p);
  return svg;
}

export const errorText = (e) => {
  if (e instanceof AppError) return t(e.key, Object.fromEntries(Object.entries(e.vars).map(([k, v]) => [k, typeof v === 'number' ? money(v) : v])));
  console.error(e);
  return t('err.unknown');
};

let toastTimer;
export function toast(message, bad = false) {
  let el = document.querySelector('.toast');
  if (!el) { el = h('div.toast', { role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  el.textContent = message; el.classList.toggle('bad', bad); el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 6000 : 3500);
}
export const act = (fn) => async (e) => {
  const b = e?.currentTarget; if (b?.tagName === 'BUTTON') b.disabled = true;
  try { await fn(e); } catch (x) { toast(errorText(x), true); } finally { if (b) b.disabled = false; }
};

export const btn = (label, onclick, { kind = '', ic, ...rest } = {}) => h('button.btn', { type: 'button', class: kind, onclick: act(onclick), ...rest }, ic && icon(ic), h('span', {}, label));

let ids = 0;
export function field(label, input, hint) {
  const id = input.id || (input.id = `f${ids++}`);
  return h('div.field', {}, h('label', { for: id }, label), input, hint && h('p.hint', {}, hint));
}
export const text = (props = {}) => h('input', { type: 'text', autocomplete: 'off', ...props });
export const number = (props = {}) => h('input', { type: 'text', inputmode: 'numeric', dir: 'ltr', autocomplete: 'off', ...props });
// Shows 125,000 while typing, in any digits.
export function moneyInput(props = {}) {
  const el = number(props);
  const tidy = () => { const d = digits(el.value).replace(/\D/g, ''); el.value = d ? money(Number(d)) : ''; };
  el.addEventListener('input', tidy); tidy();
  return el;
}
export const select = (options, value, props = {}) => {
  const el = h('select', props, options.map(([v, l]) => h('option', { value: v }, l)));
  el.value = value ?? options[0][0];
  return el;
};
export const check = (label, checked, onchange, props = {}) => {
  const box = h('input', { type: 'checkbox', role: 'switch', checked, onchange, ...props });
  return h('label.switch', {}, h('span', {}, label), box);
};

// A form in a dialog. onsubmit may throw: the message appears inside and nothing closes.
export function dialog({ title, body, submit, onsubmit, danger, wide }) {
  return new Promise((resolve) => {
    const error = h('p.form-error', { role: 'alert', hidden: true });
    const ok = submit && h('button.btn', { type: 'submit', class: danger ? 'danger' : 'primary' }, h('span', {}, submit));
    let result;
    const d = h('dialog', { class: wide ? 'wide' : '', 'aria-label': title, onclose: () => { d.remove(); resolve(result); } },
      h('form', { method: 'dialog', novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        ok.disabled = true; error.hidden = true;
        try { result = (await onsubmit?.()) ?? true; d.close(); } catch (x) { error.textContent = errorText(x); error.hidden = false; } finally { ok.disabled = false; }
      } },
      h('header', {}, h('h2', {}, title), h('button.icon-btn', { type: 'button', 'aria-label': t('close'), onclick: () => d.close() }, icon('x'))),
      h('div.dialog-body', {}, body), error,
      h('footer', {}, ok, h('button.btn', { type: 'button', onclick: () => d.close() }, h('span', {}, submit ? t('back') : t('close'))))));
    document.body.append(d); d.showModal();
    (d.querySelector('.dialog-body input:not([type=checkbox]), .dialog-body select, .dialog-body textarea') || ok || d).focus();
  });
}
export const closeDialogs = () => document.querySelectorAll('dialog').forEach((d) => d.close());

export const empty = (title, help, action) => h('div.empty', {}, h('strong', {}, title), h('p', {}, help), action);
export const badge = (label, kind = '') => h('span.badge', { class: kind }, label);
export const tabs = (items, current, onpick) => h('div.tabs', { role: 'group' }, items.map(([v, l]) =>
  h('button', { type: 'button', 'aria-pressed': String(v === current), onclick: () => onpick(v) }, l)));
export const page = (title, actions, ...body) => h('section.page', {}, h('div.page-head', {}, h('h1', {}, title), h('div.actions', {}, actions)), body);
export const searchBox = (placeholder, value, oninput, props = {}) => {
  let timer;
  return h('input.search', { type: 'search', placeholder, 'aria-label': placeholder, value, autocomplete: 'off',
    oninput: (e) => { clearTimeout(timer); const v = e.target.value; timer = setTimeout(() => oninput(v), 120); }, ...props });
};
