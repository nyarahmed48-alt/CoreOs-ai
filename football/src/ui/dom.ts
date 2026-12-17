type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;
type Child = Node | string | null | undefined | false;

/** Tiny hyperscript helper for building DOM without a framework. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  const add = (c: Child | Child[]): void => {
    if (Array.isArray(c)) c.forEach(add);
    else if (c === null || c === undefined || c === false) return;
    else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  };
  children.forEach(add);
  return el;
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function select<T extends string>(options: { value: T; label: string }[], value: T, onChange: (v: T) => void): HTMLSelectElement {
  const s = h('select', { onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T) },
    options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  return s;
}

export function field(label: string, control: HTMLElement): HTMLElement {
  return h('div', { class: 'field' }, h('label', {}, label), control);
}

export function chips<T extends string>(options: { value: T; label: string }[], value: T, onChange: (v: T) => void): HTMLElement {
  const wrap = h('div', { class: 'chips' });
  const render = (cur: T): void => {
    clear(wrap);
    for (const o of options) {
      wrap.appendChild(h('div', { class: `chip${o.value === cur ? ' sel' : ''}`, onclick: () => { onChange(o.value); render(o.value); } }, o.label));
    }
  };
  render(value);
  return wrap;
}

export function slider(min: number, max: number, step: number, value: number, onChange: (v: number) => void, fmt: (v: number) => string): HTMLElement {
  const out = h('span', { style: 'font-weight:800;color:var(--accent)' }, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value, oninput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); out.textContent = fmt(v); onChange(v); } });
  return h('div', { style: 'display:flex;gap:10px;align-items:center' }, input, out);
}
