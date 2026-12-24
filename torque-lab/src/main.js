// Torque Lab. Entry point: boots the renderer, builds the workshop and runs the loop.
import * as THREE from 'three';
import { makeMaterials } from './core/materials.js';
import { CameraRig } from './core/camera.js';
import { attachInput } from './core/input.js';
import { View } from './core/renderer.js';
import { STEP } from './core/sim.js';
import { store, num } from './core/store.js';
import { Picker, Highlighter, LAYER, itemBox, surfacePoint } from './core/select.js';
import { Workshop } from './world/workshop.js';
import { UI } from './ui/ui.js';
import { Sound, LEVELS } from './sound/sound.js';
import { Ears } from './sound/ears.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const canvas = document.getElementById('view');
const boot = document.getElementById('boot'), bar = boot.querySelector('.bar i'), msg = document.getElementById('boot-msg');
const breathe = () => new Promise((r) => setTimeout(r, 0));

class App {
  constructor() {
    const data = store.load(), s = data.settings && typeof data.settings === 'object' ? data.settings : {};
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.store = store;
    this.settings = {
      quality: ['auto', 'low', 'medium', 'high', 'ultra'].includes(s.quality) ? s.quality : 'auto',
      cinematic: typeof s.cinematic === 'boolean' ? s.cinematic : !calm, callouts: s.callouts !== false, fps: s.fps === true, speed: num(s.speed, 0.4, 2, 1),
      sound: s.sound !== false, alarms: s.alarms !== false, volume: num(s.volume, 0, 1, LEVELS.volume), machines: num(s.machines, 0, 1, LEVELS.machines), tools: num(s.tools, 0, 1, LEVELS.tools),
    };
    this.saved = data; this.sound = new Sound(); this.sound.on = this.settings.sound; this.sound.setLevels({ volume: this.settings.volume, machines: this.settings.machines, tools: this.settings.tools });
    this.scene = new THREE.Scene();
    this.rig = new CameraRig();
    this.rig.cinematic = this.settings.cinematic; this.rig.speed = this.settings.speed;
    this.views = [
      { name: 'Workshop', t: V(-0.15, 1.42, -0.6), th: 0.46, ph: 1.515, r: 5.2, fit: 1.9 },
      { name: 'Test engine', id: 'e-rig' }, { name: 'Generator', id: 'g-frame' }, { name: 'Car engine', id: 'c-rig' }, { name: 'Diesel generator', id: 'd-skid' }, { name: 'Engine stand', id: 'stand' }, { name: 'Workbench', id: 'workbench' }, { name: 'Tool wall', id: 'toolwall' },
      { name: 'Hoist', id: 'hoist' }, { name: 'Electronics', id: 'ebench' }, { name: 'Circuit trainer', id: 'trainer' }, { name: 'Wiring board', id: 'wiring' }, { name: 'Door', id: 'door' },
    ];
    this.selected = null; this.hover = null; this.dirty = true; this.acc = 0; this.last = 0; this.saveT = 0; this.drawn = 0; this.anchor = V(0, 0, 0);
  }

  async start() {
    this.view = new View(canvas, this.scene, this.rig.camera);
    makeMaterials();
    this.shop = new Workshop(this.scene); this.shop.camera = this.rig.camera;
    const steps = this.shop.steps();
    for (let i = 0; i < steps.length; i++) {
      msg.textContent = steps[i][0]; bar.style.width = 12 + (i / steps.length) * 68 + '%';
      await breathe();
      steps[i][1]();
    }
    this.shop.onSwap = (m) => { if (this.items?.get(this.selected)?.machine === m) this.select(null); this.setHover(null); };
    this.shop.onSwapped = (m, was) => { m.fx.size0(this.view.r.domElement.height, this.rig.camera.fov); m.root.traverse((o) => { if (o.isLight) o.layers.enableAll(); }); this.ui?.deck.swap(m, was); this.ears?.swap(m, was); this.view.r.shadowMap.needsUpdate = true; this.dirty = true; };
    this.shop.onNotice = (t) => this.ui?.notice(t);
    this.shop.onSelect = (id) => { this.select(id); this.focus(id); };
    this.shop.onGone = (id) => { if (this.selected === id) this.select(null); if (this.hover === id) this.setHover(null); }; this.shop.onTouch = () => { this.touched(); this.ui?.refresh(); this.ui?.deck.refresh(true); };
    this.shop.restore(this.saved.workshop);
    this.view.lights = this.shop.lights;
    this.items = this.shop.items;
    this.hi = new Highlighter(LAYER.select); this.glow = new Highlighter(LAYER.hover);
    // Lights live on every layer, so drawing the outline mask never changes the lighting state.
    this.scene.traverse((o) => { if (o.isLight) o.layers.enableAll(); });
    this.picker = new Picker(this.scene, this.rig.camera, this.items);
    msg.textContent = 'Setting the lights'; bar.style.width = '86%'; await breathe();
    this.view.setMode(this.settings.quality);
    this.bake(2);
    bar.style.width = '96%'; await breathe();

    this.ears = new Ears(this); this.ears.alarms = this.settings.alarms;
    this.ui = new UI(this);
    this.resize(); this.ui.measure();
    Object.assign(this.rig.insetNow, this.rig.inset);
    const cam = this.saved.view, home = this.viewPose(0);
    if (cam && Array.isArray(cam.t) && cam.t.length === 3 && cam.t.every(Number.isFinite)) {
      home.t.fromArray(cam.t); this.rig.reach.clampPoint(home.t, home.t);
      home.th = num(cam.th, -1e3, 1e3, home.th); home.ph = num(cam.ph, 0.12, 1.72, home.ph); home.r = num(cam.r, 0.16, 9, home.r);
    } else this.ui.setView(0);
    // Opening move: settle in from a wider, higher position
    const n = this.rig.now; n.t.copy(home.t).add(V(0.5, 0.35, 0)); n.th = home.th - 0.42; n.ph = home.ph - 0.16; n.r = home.r * 1.15;
    this.rig.flyTo(home, 2.2);
    document.getElementById('fps').hidden = !this.settings.fps;

    attachInput(canvas, this.rig, {
      hover: (x, y) => { this.hoverAt = [x, y]; },
      dragStart: () => { this.setHover(null); this.hoverAt = null; canvas.classList.add('drag'); this.ui.closeMenu(); this.ui.setView(-1); },
      touch: (type) => { this.shop.touch = type !== 'mouse'; },
      tap: (x, y, type) => this.tap(x, y, type), doubleTap: (x, y, type) => { if (this.wiring?.tapAt(x, y, type)) return this.tap(x, y, type); const h = this.pick(x, y, type); if (h) { this.select(h.id); this.focus(h.id); } },
      options: (x, y, type) => this.options(x, y, type),
      canGrab: (x, y, type) => { const e = this.shop.active; if (this.wiring) { this.end = this.wiring.grabAt(x, y, type); return !!this.end; } return !!this.selected && e.canGrab(this.selected) && this.pick(x, y, type)?.id === this.selected; },
      grab: (x, y) => this.grab(x, y), move: (x, y) => this.dragPart(x, y),
      drop: () => { if (this.wiring?.held) { this.wiring.end(); this.ui.tag(''); } else this.shop.active.release(); canvas.classList.remove('drag'); this.view.r.shadowMap.needsUpdate = true; this.touched(); this.ui.refresh(); },
    });
    addEventListener('pointerup', () => canvas.classList.remove('drag'));
    addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    addEventListener('keydown', (e) => this.key(e));
    for (const k of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(k, () => { if (!this.sound.live) this.sound.wake(); }, { capture: true, passive: true });
    document.addEventListener('change', (e) => { if (e.target.matches?.('input[type=checkbox],input[type=radio]')) this.ears.ui('switch'); }); document.addEventListener('click', (e) => { if (e.target.closest?.('button')) this.ears.ui('tap'); });
    addEventListener('pagehide', () => { this.save(); this.sound.rest(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.save(); this.sound.rest(); } else { this.last = 0; this.poke(); if (this.sound.ctx) this.sound.wake(); } });
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.sound.rest(); this.save(); window.TL_FAIL('The graphics driver stopped', 'Your device reset its 3D graphics, usually to free memory. Your layout is saved. Try again to carry on.'); });

    this.view.render();
    bar.style.width = '100%'; boot.classList.add('done'); setTimeout(() => { boot.hidden = !this.lost; }, 550);
    requestAnimationFrame((t) => this.loop(t));
  }

  // --- loop: fixed-step simulation, drawing only when something changed ---------
  loop(t) {
    if (this.lost) return;
    requestAnimationFrame((q) => this.loop(q));
    const dt = this.last ? Math.min(0.1, (t - this.last) / 1000) : 1 / 60;
    this.last = t;
    this.acc += dt;
    while (this.acc >= STEP) { this.shop.step(STEP); this.acc -= STEP; }
    const f = this.shop.frame(this.acc / STEP, dt);
    this.ui.deck.anim?.(); this.ears.frame(dt);
    if (this.keys) this.driveKeys(dt);
    const cam = this.rig.update(dt);
    if (this.hoverAt) { this.checkHover(...this.hoverAt); this.hoverAt = null; }
    if (f.shadow) this.view.r.shadowMap.needsUpdate = true;
    if (f.move) { this.ui.refresh(); this.ui.deck.refresh(); }
    if ((this.shop.machines.some((m) => m.sim.turning) || this.shop.wiring.h.wires.length) && t - (this.savedAt || 0) > 10000) { this.savedAt = t; this.save(); }
    if (this.shop.relight && !f.shadow) { this.shop.relight = 0; this.bake(1); this.dirty = true; }
    const clock = this.shop.tickClock();
    const go = cam || f.move || this.dirty;
    if (go || clock) {
      this.dirty = false;
      this.view.render(this.hi.group, this.glow.group);
      this.leader();
      this.drawn++;
      // Only back-to-back frames say anything about speed.
      if (go && this.wasGo) { if (this.view.sample(dt)) this.resize(); if (this.settings.fps) this.showFps(); }
    }
    if (!go && this.wasGo) this.queueSave();
    this.wasGo = go;
  }
  poke() { this.dirty = true; }
  touched() { this.dirty = true; this.queueSave(); }
  bake(passes) {
    const hide = [this.items.get('stand').group, this.items.get('hoist').group, ...this.shop.machines.map((m) => m.root), this.shop.wiring.group];
    this.view.bakeEnvironment(hide, passes);
  }
  resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    this.view.resize(w, h); this.rig.resize(w, h); for (const m of this.shop.machines) m.fx.size0(this.view.r.domElement.height, this.rig.camera.fov); this.shop.wiring.fx.size0(this.view.r.domElement.height, this.rig.camera.fov); this.shop.screen = { w, h }; this.ui?.measure(); this.dirty = true;
  }
  showFps() {
    const s = this.view.stat, o = document.getElementById('fps'), now = performance.now();
    if (now - (this.fpsT || 0) < 400) return; this.fpsT = now;
    o.textContent = `${Math.round(1000 / s.ms)} fps`; o.title = `${this.view.r.info.render.calls} draw calls, ${Math.round(this.view.r.info.render.triangles / 1000)}k triangles`;
  }

  // The wiring board, while you are working at it
  get wiring() { const w = this.shop.wiring; return this.shop.active === w && !this.ui.deck.box.hidden ? w : null; }

  // --- selection --------------------------------------------------------------
  pick(x, y, type) { return this.picker.pick(x, y, this.rig.w, this.rig.h, type !== 'mouse'); }
  checkHover(x, y) { if (this.wiring?.hoverAt(x, y)) { this.setHover(null); canvas.classList.add('over'); this.dirty = true; return; } if (!this.hover) canvas.classList.remove('over'); const h = this.picker.pick(x, y, this.rig.w, this.rig.h, false); this.setHover(h?.id || null); }
  setHover(id) {
    if (id === this.hover) return;
    this.hover = id; canvas.classList.toggle('over', !!id);
    this.glow.set(id && id !== this.selected ? this.items.get(id).group : null); this.dirty = true;
  }
  // --- moving a loose part by hand: it slides with the pointer, and its depth eases towards where it belongs ---
  grab(x, y) {
    if (this.wiring) { this.wiring.begin(this.end, x, y); this.setHover(null); this.hoverAt = null; canvas.classList.add('drag'); this.ui.closeMenu(); this.ui.tag(this.wiring.label, x, y); return true; }
    const e = this.shop.active, id = this.selected; if (!e.grab(id)) return false;
    const g = this.items.get(id).group, p = g.getWorldPosition(V(0, 0, 0)), q = p.clone().project(this.rig.camera);
    this.held = { dx: (q.x * 0.5 + 0.5) * this.rig.w - x, dy: (0.5 - q.y * 0.5) * this.rig.h - y, d: p.distanceTo(this.rig.camera.position) };
    this.setHover(null); this.hoverAt = null; canvas.classList.add('drag'); this.ui.closeMenu(); this.ui.refresh(); return true;
  }
  dragPart(x, y) {
    if (this.wiring?.held) { this.wiring.drag(x, y); this.ui.tag(this.wiring.label, x, y); this.dirty = true; return; }
    const e = this.shop.active, c = this.rig.camera, h = this.held, X = x + h.dx, Y = y + h.dy, w = this.rig.w, H = this.rig.h;
    const home = e.homeWorld(e.held).p.multiplyScalar(e.k).add(e.root.position), s = home.clone().project(c), off = Math.hypot((s.x * 0.5 + 0.5) * w - X, (0.5 - s.y * 0.5) * H - Y), k = THREE.MathUtils.smoothstep(1 - off / (Math.min(w, H) * 0.7), 0, 0.8);
    const ray = V((X / w) * 2 - 1, 1 - (Y / H) * 2, 0.5).unproject(c).sub(c.position).normalize();
    e.dragTo(ray.multiplyScalar(THREE.MathUtils.lerp(h.d, home.distanceTo(c.position), k)).add(c.position)); this.dirty = true;
  }
  tap(x, y, type) { this.ui.closeMenu(); const t = this.wiring?.tapAt(x, y, type); if (t) return this.select(this.wiring.tap(t)); const h = this.pick(x, y, type); this.select(h?.id || null, h?.point); }
  select(id, point) {
    const it = id ? this.items.get(id) : null;
    this.selected = it ? id : null;
    this.setHover(null);
    this.hi.set(it ? it.group : null);
    if (it) {
      // Keep the pointer attached to the exact spot that was tapped, even while the part moves.
      this.anchor = it.group.worldToLocal(point ? point.clone() : surfacePoint(it.group, it.view.t));
    }
    if (it) this.bay(it); this.shop.wiring.chosen(this.selected); for (const m of this.shop.machines) m.showGhost(it?.machine === m ? it.part || null : null);
    this.ui.show(it); this.dirty = true;
  }
  // A machine's panel is out whenever you are working at that machine.
  bay(it) { const m = it && (it.machine || this.shop.benchOf[it.id]); if (m) { this.shop.active = m; this.ui.deck.use(m); } this.ui.deck.show(!!m); }
  leader() {
    const it = this.selected && this.settings.callouts ? this.items.get(this.selected) : null;
    if (!it) return this.ui.drawLeader(null);
    const p = it.group.localToWorld(this.anchor.clone()).project(this.rig.camera);
    this.ui.drawLeader(p.z < 1 ? { x: (p.x * 0.5 + 0.5) * this.rig.w, y: (0.5 - p.y * 0.5) * this.rig.h } : null);
  }
  sizeOf(it) {
    if (it.size) return it.size;
    const s = itemBox(it.group).getSize(V(0, 0, 0)), f = (v) => (v >= 2 ? v.toFixed(2) : Math.round(v * 1000));
    return Math.max(s.x, s.y, s.z) >= 2 ? `${s.x.toFixed(2)} × ${s.z.toFixed(2)} × ${s.y.toFixed(2)} m` : `${f(s.x)} × ${f(s.z)} × ${f(s.y)} mm`;
  }
  pose(it) {
    const v = it.view, t = v.t ? v.t.clone() : itemBox(it.group).getCenter(V(0, 0, 0));
    return { t, th: v.th, ph: v.ph, r: this.rig.fitDistance(v.fit, v.wide) };
  }
  viewPose(i) { const v = this.views[i]; return v.id ? this.pose(this.items.get(v.id)) : { t: v.t.clone(), th: v.th, ph: v.ph, r: Math.min(v.r, this.rig.fitDistance(v.fit)) }; }
  goView(i) { if (this.views[i].id === 'trainer') { this.select('trainer'); this.focus('trainer'); return; } this.select(null); this.bay(this.views[i].id ? this.items.get(this.views[i].id) : null); this.rig.flyTo(this.viewPose(i)); this.ui.setView(i); }
  focus(id) { const it = this.items.get(id); if (!it) return; this.rig.flyTo(this.pose(it)); this.ui.setView(this.views.findIndex((v) => v.id === id)); }
  cycle(d) {
    const cur = this.items.get(this.selected), ids = cur?.bolt && cur.bolt.n > 1 ? cur.bolt.part.bolts.map((f) => f.id) : [...this.items.values()].filter((i) => i.group.visible && !i.skip).map((i) => i.id), k = ids.indexOf(this.selected);
    const id = ids[k < 0 ? (d > 0 ? 0 : ids.length - 1) : (k + d + ids.length) % ids.length];
    this.select(id); this.focus(id);
  }
  hide(id) {
    const it = this.items.get(id); it.group.visible = false; this.stale(); if (this.selected === id) this.select(null);
    this.view.r.shadowMap.needsUpdate = true; this.ui.notice(`${it.name} hidden. Press and hold anywhere to bring it back.`); this.touched();
  }
  stale() { for (const m of this.shop.machines) m.boltsDirty = true; }
  get hidden() { return [...this.items.values()].filter((i) => !i.group.visible); }
  showAll() { for (const i of this.items.values()) i.group.visible = true; this.stale(); this.view.r.shadowMap.needsUpdate = true; this.touched(); }
  options(x, y, type) {
    if (this.wiring?.tapAt(x, y, type)) return false; // a terminal: the finger is about to pull a wire, and a tap opens its sheet
    const h = this.pick(x, y, type), it = h && this.items.get(h.id), e = [];
    if (it) {
      if (type !== 'mouse') navigator.vibrate?.(12);
      this.select(h.id, h.point);
      e.push(['Look closer', () => this.focus(h.id)]);
      for (const c of it.controls || []) {
        if (c.type === 'button') e.push([c.label(), () => { c.run(); this.touched(); }]);
        if (c.type === 'toggle') { const on = c.get(); e.push([it.id === 'chest' ? `${on ? 'Close' : 'Open'} ${c.label.toLowerCase()}` : `Turn ${on ? 'off' : 'on'}`, () => { c.set(!on); this.touched(); this.ui.refresh(); }]); }
        if (c.id === 'turn' && c.min < 0) e.push(['Turn upside down', () => { c.set(Math.abs(c.get()) > 90 ? 0 : 180); this.touched(); this.ui.refresh(); }], ['Set upright', () => { c.set(0); this.touched(); this.ui.refresh(); }]);
      }
      e.push(['Hide', () => this.hide(h.id)]);
    } else e.push(['Go to workshop view', () => this.goView(0)]);
    if (this.hidden.length) e.push([`Show ${this.hidden.length} hidden`, () => this.showAll()]);
    this.ui.openMenu(x, y, it ? it.name : 'Workshop', e);
  }

  // --- keyboard ----------------------------------------------------------------
  key(e) {
    if (!this.ui.modal && this.wiring && (e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) { if (e.key.toLowerCase() === 'y' || e.shiftKey) this.wiring.h.redo(); else this.wiring.h.undo(); e.preventDefault(); this.shop.onTouch(); return; }
    if (this.ui.modal || e.ctrlKey || e.metaKey || e.altKey) return;
    const inField = e.target.matches?.('input'), k = e.key, low = k.toLowerCase();
    if (k === 'Escape') { this.ui.closeMenu(); this.select(null); canvas.focus({ preventScroll: true }); return; }
    if (inField && /^(Arrow|Home|End|Page| )/.test(k)) return;
    const hold = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd', w: 'pu', s: 'pd', a: 'pl', d: 'pr', '+': 'zi', '=': 'zi', '-': 'zo', _: 'zo' }[k.length === 1 ? low : k];
    if (hold) {
      if (!this.keys) { this.keys = new Map(); addEventListener('keyup', (u) => this.keys.delete(u.code)); addEventListener('blur', () => this.keys.clear()); }
      this.keys.set(e.code, hold); this.ui.setView(-1); e.preventDefault(); return;
    }
    if ((k === 'Delete' || k === 'Backspace') && this.items.get(this.selected)?.wire) { this.wiring?.removeWire(this.items.get(this.selected).wire); this.shop.onTouch(); e.preventDefault(); return; }
    if (low === 'f' && this.selected) this.focus(this.selected);
    else if (low === 'h') { if (e.shiftKey) this.showAll(); else if (this.selected) this.hide(this.selected); }
    else if (k === ']') this.cycle(1); else if (k === '[') this.cycle(-1);
    else if (low === 'm') this.setSetting('sound', !this.settings.sound);
    else if (k === '?') this.ui.open(document.getElementById('help'));
    else if (!this.ui.deck.box.hidden && k === ' ' && (e.target === canvas || e.target === document.body)) { const m = this.shop.active; m.paused = !m.paused; e.preventDefault(); this.ui.deck.refresh(true); this.touched(); }
    else if (!this.ui.deck.box.hidden && (k === ',' || k === '.')) { this.shop.active.turnBy(k === '.' ? 1 : -1); this.touched(); }
    else if (/^[1-9]$/.test(k) && this.views[k - 1]) this.goView(k - 1);
  }
  driveKeys(dt) {
    const s = 420 * dt;
    for (const h of this.keys.values()) {
      if (h === 'l') this.rig.orbit(s, 0); if (h === 'r') this.rig.orbit(-s, 0); if (h === 'u') this.rig.orbit(0, s); if (h === 'd') this.rig.orbit(0, -s);
      if (h === 'pl') this.rig.pan(s, 0); if (h === 'pr') this.rig.pan(-s, 0); if (h === 'pu') this.rig.pan(0, s); if (h === 'pd') this.rig.pan(0, -s);
      if (h === 'zi') this.rig.zoom(Math.exp(-1.6 * dt)); if (h === 'zo') this.rig.zoom(Math.exp(1.6 * dt));
    }
  }

  // --- settings and saving -------------------------------------------------------
  setSetting(k, v) {
    this.settings[k] = v;
    if (k === 'quality') { this.view.setMode(v); this.resize(); }
    if (k === 'cinematic') this.rig.cinematic = v;
    if (k === 'speed') this.rig.speed = v;
    if (k === 'sound') { this.sound.setOn(v); this.ui.soundNote(); }
    if (k === 'alarms') this.ears.alarms = v;
    if (k === 'volume' || k === 'machines' || k === 'tools') this.sound.setLevels({ [k]: v });
    if (k === 'fps') document.getElementById('fps').hidden = !v;
    this.touched();
  }
  queueSave() { clearTimeout(this.saveT); this.saveT = setTimeout(() => this.save(), 600); }
  save() { clearTimeout(this.saveT); store.save({ v: 1, settings: this.settings, workshop: this.shop.state(), view: this.rig.save() }); }
  resetWorkshop() { this.select(null); this.shop.restore({}); this.ears.reset(); this.bake(1); this.goView(0); this.save(); this.ui.notice('Workshop reset.'); }
  eraseAll() { store.erase(); clearTimeout(this.saveT); location.reload(); }
}

(async () => {
  const app = new App();
  try {
    await app.start();
    window.TORQUE = app; // used by the automated checks
    try { sessionStorage.removeItem('torquelab.cdn'); } catch { /* storage blocked */ }
  } catch (err) {
    console.error(err);
    const gl = !app.view;
    window.TL_FAIL(gl ? 'This browser cannot show 3D graphics' : 'The workshop did not finish loading',
      gl ? 'Torque Lab needs WebGL 2. Update your browser, or turn on hardware acceleration in its settings, then try again.' : 'Something went wrong while building the scene. Close other heavy tabs to free memory, then try again.');
  }
})();
