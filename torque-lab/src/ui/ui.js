// DOM interface. Holds no game rules: it reads and drives what each item exposes.
import { Deck } from './deck.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export class UI {
  constructor(app) {
    this.app = app; this.item = null; this.live = []; this.folded = false; this.noticeT = 0;
    this.leader = $('leader'); this.paths = [...this.leader.querySelectorAll('path')]; this.dots = [...this.leader.querySelectorAll('circle')];
    const nav = $('views');
    app.views.forEach((v, i) => {
      const b = el('button', { type: 'button', textContent: v.name });
      b.setAttribute('aria-keyshortcuts', String(i + 1));
      b.onclick = () => { app.goView(i); b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); };
      nav.append(b);
    });
    $('sheet-close').onclick = () => app.select(null);
    $('sheet-fold').onclick = () => this.fold(!this.folded);
    $('btn-settings').onclick = () => this.openSettings();
    $('btn-sound').onclick = () => app.setSetting('sound', !app.settings.sound);
    $('btn-help').onclick = () => this.open($('help'));
    for (const d of document.querySelectorAll('dialog')) {
      d.querySelector('[data-close]').onclick = () => d.close();
      d.addEventListener('click', (e) => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } });
    }
    this.buildSettings();
    this.deck = new Deck(app, this);
    addEventListener('pointerdown', (e) => { if (!$('menu').hidden && !$('menu').contains(e.target)) this.closeMenu(); }, true);
    $('menu').addEventListener('keydown', (e) => {
      const b = [...$('menu').querySelectorAll('button')], i = b.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { b[(i + 1) % b.length].focus(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { b[(i + b.length - 1) % b.length].focus(); e.preventDefault(); }
      if (e.key === 'Escape') { this.closeMenu(); $('view').focus(); }
      e.stopPropagation();
    });
    new ResizeObserver(() => this.measure()).observe($('sheet'));
  }
  get modal() { return !!document.querySelector('dialog[open]'); }
  open(d) { this.closeMenu(); d.showModal(); }
  setView(i) { [...$('views').children].forEach((b, k) => b.setAttribute('aria-current', String(k === i))); }

  // Reports how much of the screen the interface covers, so the camera can frame around it.
  measure() {
    const s = $('sheet'), W = innerWidth, H = innerHeight, top = $('top').getBoundingClientRect().bottom, nav = $('views').getBoundingClientRect().top;
    const ins = { l: 0, r: 0, t: top, b: H - nav };
    const k = $('deck'), kr = k.getBoundingClientRect();
    if (!k.hidden) { if (kr.width > W * 0.8) ins.b = H - kr.top; else if (this.deck?.open) ins.l = kr.right; }
    document.body.style.setProperty('--deck', !k.hidden && kr.width > W * 0.8 ? `${kr.height + 6}px` : '0px');
    if (!s.hidden) {
      const r = s.getBoundingClientRect();
      if (r.width > W * 0.8) ins.b = H - r.top;
      else if (!this.folded) ins.r = W - r.left;
    }
    this.app.rig.setInset(ins);
    this.app.poke();
  }

  // --- item sheet ---
  show(item) {
    this.stopHold?.();
    this.item = item; this.live = []; this.sig = null;
    if (item && this.deck?.small && this.deck.open) { this.deck.open = false; this.deck.build(); }
    const s = $('sheet');
    if (!item) { s.hidden = true; this.leader.classList.remove('on'); this.measure(); return; }
    s.hidden = false;
    this.fill(item);
    $('sheet-actions').replaceChildren(
      el('button', { type: 'button', textContent: 'Look closer', onclick: () => this.app.focus(item.id) }),
      el('button', { type: 'button', textContent: 'Hide', onclick: () => this.app.hide(item.id) }),
    );
    $('sheet-body').scrollTop = 0;
    this.refresh(); this.measure();
  }
  // What a part offers depends on the state of the machine, so its panel is rebuilt whenever that changes.
  fill(item) {
    this.sig = item.sig?.() ?? null; this.live = [];
    $('sheet-name').textContent = item.name; $('sheet-kind').textContent = item.kind; $('sheet-text').textContent = item.text;
    $('sheet-facts').replaceChildren(...[...(item.facts || []), ['Size', this.app.sizeOf(item)]].map(([a, b]) => el('div', {}, el('dt', { textContent: a }), el('dd', { textContent: b }))));
    const box = $('sheet-controls'), had = box.contains(document.activeElement) ? document.activeElement.textContent : null;
    box.replaceChildren(...(item.controls || []).map((c) => this.control(c)));
    if (had !== null) (([...box.querySelectorAll('button')].find((b) => b.textContent === had) || box.querySelector('button,input'))?.focus({ preventScroll: true }));
  }
  fold(f) {
    this.folded = f; $('sheet').classList.toggle('folded', f);
    $('sheet-fold').setAttribute('aria-expanded', String(!f)); $('sheet-fold').setAttribute('aria-label', f ? 'Expand panel' : 'Collapse panel');
    this.measure();
  }
  control(c, live = this.live, after) {
    const id = 'c-' + Math.random().toString(36).slice(2, 8), done = () => { this.app.touched(); this.refresh(); after?.(); };
    if (c.type === 'slider') {
      const out = el('output', {}), inp = el('input', { type: 'range', id, min: c.min, max: c.max, step: c.step });
      inp.oninput = () => { c.set(+inp.value); done(); };
      live.push(() => { const v = c.get(); if (document.activeElement !== inp || Math.abs(inp.value - v) > c.step) inp.value = v; out.textContent = c.show ? c.show() : `${Math.round(v)}${c.unit === '°' || c.unit === '%' ? '' : ' '}${c.unit}`; });
      return el('div', { className: 'ctl slide' }, el('div', { className: 'lab' }, el('label', { htmlFor: id, textContent: c.label }), out), inp);
    }
    if (c.type === 'toggle') {
      const inp = el('input', { type: 'checkbox', id }); inp.setAttribute('role', 'switch');
      inp.onchange = () => { c.set(inp.checked); done(); };
      live.push(() => { inp.checked = c.get(); });
      return el('label', { className: 'switch' }, el('span', { textContent: c.label }), inp, el('i'));
    }
    if (c.type === 'button') {
      const b = el('button', { type: 'button', className: c.quiet ? 'wide' : 'wide primary' }); b.onclick = () => { c.run(); done(); };
      live.push(() => { b.textContent = c.label(); });
      return el('div', { className: 'ctl' }, b);
    }
    if (c.type === 'note') return el('p', { className: 'note', textContent: c.text });
    if (c.type === 'gauge') { // torque bar: green band is the specified value, red is where the bolt starts to stretch
      const o = el('output'), i = el('i'), st = el('span'), pc = (v) => Math.min(100, (v / c.max) * 100) + '%', band = el('b', { className: 'band' }), red = el('b', { className: 'red' }); band.style.left = pc(c.spec * 0.9); band.style.width = pc(c.spec * 0.25); red.style.left = pc(c.yield); red.style.right = 0;
      live.push(() => { const v = c.get(); i.style.width = pc(v); o.textContent = `${v < 10 ? v.toFixed(1) : Math.round(v)} ${c.unit}`; st.textContent = c.state(); });
      return el('div', { className: 'ctl gauge' }, el('div', { className: 'lab' }, st, o), el('div', { className: 'track' }, band, red, i), el('div', { className: 'lab small' }, el('span', { textContent: `Correct at ${c.spec} ${c.unit}` }), el('span', { textContent: `Stretches at ${Math.round(c.yield)} ${c.unit}` })));
    }
    if (c.type === 'readout') {
      const o = el('output'); live.push(() => { o.textContent = c.get(); });
      return el('div', { className: 'ctl' }, el('span', { textContent: c.label }), o);
    }
    const pair = el('div', { className: 'pair' }, ...c.items.map((h) => this.holdButton(h, c.label)));
    return el('div', { className: 'ctl' }, el('span', { textContent: c.label }), pair);
  }
  // Runs while pressed, like a real pendant control. Works with pointer or keyboard.
  holdButton(h, group) {
    const b = el('button', { type: 'button', textContent: h.label }); b.setAttribute('aria-label', `${group} ${h.label.toLowerCase()}, press and hold`);
    let on = false;
    const stop = () => { if (!on) return; on = false; b.classList.remove('held'); h.stop(); this.stopHold = null; this.app.touched(); };
    const go = () => { if (on) return; on = true; b.classList.add('held'); this.stopHold = stop; h.start(); this.app.touched(); };
    b.onpointerdown = (e) => { if (e.button) return; b.setPointerCapture(e.pointerId); go(); };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = b.onblur = stop;
    b.onkeydown = (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); go(); } };
    b.onkeyup = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stop(); } };
    b.oncontextmenu = (e) => e.preventDefault();
    return b;
  }
  refresh() { if (this.item?.sig && !this.stopHold && this.item.sig() !== this.sig) this.fill(this.item); for (const f of this.live) f(); }

  // Drawing-style leader from the part to its name plate.
  drawLeader(p) {
    const s = $('sheet');
    if (!this.item || !p || s.hidden) { this.leader.classList.remove('on'); return; }
    const r = s.getBoundingClientRect(), below = r.width > innerWidth * 0.8;
    const inside = p.x > r.left - 8 && p.x < r.right + 8 && p.y > r.top - 8 && p.y < r.bottom + 8;
    if (inside || p.x < 0 || p.y < 0 || p.x > innerWidth || p.y > innerHeight) { this.leader.classList.remove('on'); return; }
    let end, elbow;
    if (below) { const x = Math.max(r.left + 40, Math.min(r.right - 40, p.x + 46)); end = [x, r.top]; elbow = [x, Math.min(r.top - 6, Math.max(p.y, r.top - 34))]; }
    else { const y = r.top + 34; end = [r.left, y]; elbow = [Math.max(p.x, r.left - 40), y]; }
    const dx = elbow[0] - p.x, dy = elbow[1] - p.y, L = Math.hypot(dx, dy) || 1, k = Math.min(1, 7 / L);
    const d = `M${p.x + dx * k} ${p.y + dy * k}L${elbow[0]} ${elbow[1]}L${end[0]} ${end[1]}`;
    this.paths.forEach((q) => q.setAttribute('d', d));
    this.dots.forEach((q) => { q.setAttribute('cx', p.x); q.setAttribute('cy', p.y); });
    this.leader.classList.add('on');
  }

  // --- options menu ---
  openMenu(x, y, title, entries) {
    const m = $('menu');
    m.replaceChildren(el('p', { textContent: title }), ...entries.map(([label, run]) => { const b = el('button', { type: 'button', textContent: label, onclick: () => { this.closeMenu(); run(); } }); b.setAttribute('role', 'menuitem'); return b; }));
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x + 6)) + 'px';
    m.style.top = Math.max(8, Math.min(innerHeight - r.height - 8, y + 6)) + 'px';
    m.querySelector('button')?.focus({ preventScroll: true });
  }
  tag(t, x, y) { const n = $('tag'); n.hidden = !t; if (!t) return; n.textContent = t; const w = n.offsetWidth; n.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px'; n.style.top = Math.max(8, y - 74) + 'px'; }
  closeMenu() { $('menu').hidden = true; }
  notice(t) {
    const n = $('notice'); n.textContent = t; n.classList.add('on');
    clearTimeout(this.noticeT); this.noticeT = setTimeout(() => n.classList.remove('on'), 3200);
  }

  // --- settings ---
  buildSettings() {
    const a = this.app, S = a.settings, seg = document.querySelector('#quality .seg');
    for (const [v, t] of [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]) {
      const i = el('input', { type: 'radio', name: 'quality', value: v, checked: S.quality === v });
      i.onchange = () => { a.setSetting('quality', v); this.qualityNote(); };
      seg.append(el('label', {}, i, el('span', { textContent: t })));
    }
    let rows = $('sound-rows');
    const toggle = (key, label) => { const i = el('input', { type: 'checkbox', checked: S[key] }); i.setAttribute('role', 'switch'); i.onchange = () => a.setSetting(key, i.checked); rows.append(el('label', { className: 'switch' }, el('span', { textContent: label }), i, el('i'))); };
    const level = (key, label) => { const o = el('output'), r = el('input', { type: 'range', id: 'lv-' + key, min: 0, max: 100, step: 5, value: Math.round(S[key] * 100) }), show = () => { o.textContent = r.value + '%'; }; show(); r.oninput = () => { a.setSetting(key, r.value / 100); show(); }; r.onchange = () => { if (key !== 'machines') a.ears.ui('switch'); }; rows.append(el('div', { className: 'ctl slide' }, el('div', { className: 'lab' }, el('label', { htmlFor: r.id, textContent: label }), o), r)); };
    toggle('sound', 'Play sound'); this.soundBox = rows.querySelector('input'); level('volume', 'Volume'); level('machines', 'Engines and motors'); level('tools', 'Tools, switches and sparks'); toggle('alarms', 'Warning beeps'); this.soundNote();
    rows = $('set-rows');
    toggle('cinematic', 'Smooth camera moves'); toggle('callouts', 'Pointer line to selected part'); toggle('fps', 'Show frame rate');
    const out = el('output'), r = el('input', { type: 'range', id: 'sens', min: 40, max: 200, step: 5, value: S.speed * 100 });
    const lab = () => { out.textContent = r.value + '%'; }; lab();
    r.oninput = () => { a.setSetting('speed', r.value / 100); lab(); };
    rows.append(el('div', { className: 'ctl slide' }, el('div', { className: 'lab' }, el('label', { htmlFor: 'sens', textContent: 'Orbit speed' }), out), r));
    const arm = (label, sure, run) => { // asks once more before doing something that cannot be undone
      const b = el('button', { type: 'button', textContent: label, className: 'danger' }); let t = 0;
      const calm = () => { clearTimeout(t); t = 0; b.textContent = label; b.classList.remove('armed'); };
      b.onclick = () => { if (t) { calm(); run(); } else { b.textContent = sure; b.classList.add('armed'); t = setTimeout(calm, 4000); } };
      return b;
    };
    $('set-actions').append(
      arm('Reset the workshop', 'Tap again to reset', () => { a.resetWorkshop(); $('settings').close(); }),
      arm('Erase saved data', 'Tap again to erase', () => a.eraseAll()),
    );
  }
  soundNote() {
    const a = this.app, on = a.settings.sound, b = $('btn-sound'), can = a.sound.can; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('off', !on); b.title = on ? 'Mute (M)' : 'Turn sound on (M)'; b.hidden = !can; this.soundBox.checked = on; for (const i of $('sound-rows').querySelectorAll('input')) if (i !== this.soundBox) i.disabled = !on;
    $('sound-note').textContent = !can ? 'This browser cannot play the game\'s sound.' : 'On an iPhone or iPad, the silent switch also mutes the game.';
  }
  openSettings() { this.soundNote(); this.qualityNote(); this.saveNote(); this.open($('settings')); }
  qualityNote() {
    const v = this.app.view, n = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' }[v.level];
    const what = { low: 'Shadows only. Best for older phones.', medium: 'Adds bloom and sunlight shadows.', high: 'Adds ambient occlusion and sharper shadows.', ultra: 'Highest resolution and shadow detail.' }[v.level];
    $('quality-note').textContent = v.mode === 'auto' ? `Auto adjusts to keep the picture smooth. Now using ${n}.` : what;
  }
  saveNote() { $('save-note').textContent = this.app.store.ok ? 'Your settings and workshop layout save automatically in this browser.' : 'This browser is blocking storage, so nothing will be saved after you close the page.'; }
}
