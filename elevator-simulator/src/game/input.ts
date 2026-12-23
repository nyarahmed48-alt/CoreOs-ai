import * as THREE from 'three';
import type { Act } from '../world/interact';
import type { Game } from './game';
import { VIEWS } from './player';
import { Store } from './save';

export const ACTIONS: Record<string, { name: string; def: string }> = {
  forward: { name: 'Walk forward', def: 'KeyW' }, back: { name: 'Walk back', def: 'KeyS' }, left: { name: 'Walk left', def: 'KeyA' }, right: { name: 'Walk right', def: 'KeyD' }, run: { name: 'Run', def: 'ShiftLeft' }, use: { name: 'Press what you point at', def: 'KeyE' }, inspect: { name: 'Inspect part', def: 'KeyI' }, lock: { name: 'Capture mouse', def: 'KeyL' },
  leverUp: { name: 'Drive lever up', def: 'ArrowUp' }, leverDown: { name: 'Drive lever down', def: 'ArrowDown' }, leverStop: { name: 'Drive lever to stop', def: 'KeyX' }, estop: { name: 'Emergency stop', def: 'KeyQ' }, doorOpen: { name: 'Open doors', def: 'KeyO' }, doorClose: { name: 'Close doors', def: 'KeyC' },
  pause: { name: 'Pause', def: 'Space' }, slower: { name: 'Slower', def: 'BracketLeft' }, faster: { name: 'Faster', def: 'BracketRight' }, car: { name: 'Switch car', def: 'Tab' }, graphs: { name: 'Engineering view', def: 'KeyG' }, forces: { name: 'Force arrows', def: 'KeyF' }, power: { name: 'Power panel', def: 'KeyP' }, machine: { name: 'Machine room panel', def: 'KeyM' }, bench: { name: 'Engineering bench', def: 'KeyB' }, help: { name: 'Control guide', def: 'KeyH' },
};
export const SPEEDS = [0.1, 1, 2, 4];

/** Mouse, touch, keyboard and gamepad, all feeding the same player and controls. */
export class Input {
  bind: Record<string, string>; down = new Set<string>(); stick = { x: 0, y: 0 }; pointer = new THREE.Vector2(9, 9); hover: { act: Act; obj: THREE.Object3D; hit?: THREE.Intersection } | null = null; private grip: Act | null = null; private heldPress = false; private ptrs = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; button: number }>(); private moved = false; private pinch = 0; private hoverT = 0; private pad: boolean[] = []; touch = matchMedia('(pointer: coarse)').matches; padName = ''; capture: ((code: string) => void) | null = null;
  constructor(private g: Game, private el: HTMLCanvasElement) {
    this.bind = { ...Object.fromEntries(Object.entries(ACTIONS).map(([k, v]) => [k, v.def])), ...(Store.get<Record<string, string>>('keys') ?? {}) };
    el.addEventListener('pointerdown', (e) => this.pd(e)); addEventListener('pointermove', (e) => this.pm(e)); addEventListener('pointerup', (e) => this.pu(e)); addEventListener('pointercancel', (e) => this.pu(e, true)); el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => { e.preventDefault(); const h = this.hover; if (h?.act.press && !h.act.part && this.g.player.view === 'walk') { h.act.press(e.deltaY < 0 ? 1 : -1, h.hit); return; } this.g.player.zoom(Math.exp(e.deltaY * 0.0011)); }, { passive: false });
    addEventListener('keydown', (e) => this.key(e)); addEventListener('keyup', (e) => { this.down.delete(e.code); if (e.code === this.bind.use) this.release(); }); addEventListener('blur', () => { this.down.clear(); this.release(); });
  }
  rebind(action: string, code: string) { for (const k of Object.keys(this.bind)) if (this.bind[k] === code) this.bind[k] = this.bind[action]; this.bind[action] = code; Store.set('keys', this.bind); }
  resetKeys() { this.bind = Object.fromEntries(Object.entries(ACTIONS).map(([k, v]) => [k, v.def])); Store.set('keys', this.bind); }
  get locked() { return document.pointerLockElement === this.el; }

  /** −1 when the player prefers to grab the scene and pull it. */
  private get sign() { return this.g.ui.prefs.flip ? -1 : 1; }
  held(a: string) { return this.down.has(this.bind[a]) ? 1 : 0; }
  private ndc(e: PointerEvent) { const r = this.el.getBoundingClientRect(); this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
  private reach() { return this.g.player.view === 'walk' ? 3.6 : 200; }
  private aim() { return this.locked ? new THREE.Vector2(0, 0) : this.pointer; }
  /** What is under the pointer. A finger is wide, so nearby controls count too. */
  private grab() {
    if (this.g.arcade.handsOff) return null;
    const w = this.g.world, h = w.pick(this.aim(), this.reach()); if (!this.touch || this.locked || h?.act.press) return h;
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, n = w.pick(new THREE.Vector2(this.pointer.x + (Math.cos(a) * 32) / innerWidth, this.pointer.y + (Math.sin(a) * 32) / innerHeight), this.reach()); if (n?.act.press) return n; } return h;
  }
  private pd(e: PointerEvent) {
    this.g.audio.unlock(); if (this.g.ui.blocking) return; (document.activeElement as HTMLElement | null)?.blur?.(); this.touch = e.pointerType !== 'mouse'; this.ndc(e); this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), button: e.button }); this.moved = false; this.pinch = 0;
    const h = this.grab(); this.hover = h; // hold-to-run controls act on press
    if (h?.act.release && h.act.press && e.button === 0) { this.grip = h.act; this.heldPress = false; const id = e.pointerId; setTimeout(() => { if (this.grip === h.act && this.ptrs.has(id) && !this.moved) { this.heldPress = true; h.act.press!(1, h.hit); } }, 130); }
  }
  private pm(e: PointerEvent) {
    if (this.locked) { this.g.player.drag(e.movementX, e.movementY); return; } const p = this.ptrs.get(e.pointerId); if (e.pointerType === 'mouse' || p) this.ndc(e); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (this.ptrs.size >= 2) { const [a, b] = [...this.ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (this.pinch) { this.g.player.zoom(this.pinch / Math.max(1, d)); if (this.g.player.view !== 'walk') this.g.player.drag(dx * 0.5 * this.sign, dy * 0.5 * this.sign, true); } this.pinch = d; this.moved = true; return; }
    if (Math.hypot(p.x - p.sx, p.y - p.sy) > (e.pointerType === 'mouse' ? 4 : 10)) this.moved = true; const f = (e.pointerType === 'mouse' ? 1 : 1.5) * this.sign; if (this.moved && !this.heldPress) this.g.player.drag(dx * f, dy * f, p.button === 2 || p.button === 1);
  }
  private pu(e: PointerEvent, cancel = false) {
    const p = this.ptrs.get(e.pointerId); if (!p) return; this.ptrs.delete(e.pointerId); this.pinch = 0; const wasHeld = this.heldPress; this.release(); if (cancel || this.moved || wasHeld) return; this.ndc(e); this.activate(p.button === 2 || e.shiftKey ? -1 : 1, p.button === 2);
  }
  release() { if (this.grip) { this.grip.release?.(); this.grip = null; } this.heldPress = false; }
  activate(dir: 1 | -1, inspectOnly = false) {
    const h = this.grab(); if (!h) { this.g.ui.inspect(null); return; } if (h.act.press && !(inspectOnly && h.act.part)) { h.act.press(dir, h.hit); h.act.release?.(); } else if (h.act.part) { this.g.inspected.add(h.act.part); if (h.act.car !== undefined) this.g.player.car = h.act.car; this.g.ui.inspect(h.act.part, h.act.car ?? this.g.player.car); this.g.audio.click(); }
  }
  private key(e: KeyboardEvent) {
    if (this.capture) { e.preventDefault(); if (e.code !== 'Escape') this.capture(e.code); this.capture = null; return; } const t = e.target as HTMLElement; if (e.code === 'Escape') { this.g.ui.escape(); return; } if (/INPUT|SELECT|TEXTAREA/.test(t.tagName) || this.g.ui.blocking) return; if (t.tagName === 'BUTTON' && ['Space', 'Enter', 'Tab'].includes(e.code)) return; const a = Object.keys(this.bind).find((k) => this.bind[k] === e.code); this.g.audio.unlock(); const view = VIEWS[+e.key - 1]; if (+e.key > 0 && this.g.arcade.digit(+e.key)) return; if (view && !e.ctrlKey && !e.metaKey && !e.altKey) { this.g.player.setView(view.id); return; } if (!a || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); if (e.repeat) return; this.down.add(e.code); this.action(a);
  }
  action(a: string) {
    if (this.g.arcade.key(a)) return;
    const g = this.g, i = g.player.car, C = g.controls; switch (a) {
      case 'use': { const h = g.world.pick(this.aim(), this.reach()); if (h?.act.release && h.act.press) { this.grip = h.act; h.act.press(1, h.hit); } else this.activate(1); break; } case 'inspect': { const h = g.world.pick(this.aim(), this.reach()); if (h?.act.part) { g.inspected.add(h.act.part); g.ui.inspect(h.act.part, h.act.car ?? i); } break; }
      case 'lock': if (this.locked) document.exitPointerLock(); else void Promise.resolve(this.el.requestPointerLock()).catch(() => g.toast('This browser does not allow mouse capture here', false)); break;
      case 'leverUp': C.press(`c${i}.lever`, 1); break; case 'leverDown': C.press(`c${i}.lever`, -1); break; case 'leverStop': if (g.sim.cars[i].mode !== 'auto') g.sim.cars[i].lever = 0; break; case 'estop': C.press(`c${i}.estop`); break; case 'doorOpen': C.press(`c${i}.open`); break; case 'doorClose': C.press(`c${i}.close`); break;
      case 'pause': g.paused = !g.paused; break; case 'slower': g.timeScale = SPEEDS[Math.max(0, SPEEDS.indexOf(g.timeScale) - 1)]; break; case 'faster': g.timeScale = SPEEDS[Math.min(3, SPEEDS.indexOf(g.timeScale) + 1)]; break; case 'car': g.player.car = 1 - i; g.benchCar = g.player.car; break;
      case 'graphs': g.ui.toggle('graphs'); break; case 'forces': g.arrows = !g.arrows; break; case 'power': g.ui.toggle('power'); break; case 'machine': g.ui.toggle('machine'); break; case 'bench': g.ui.toggle('bench'); break; case 'help': g.ui.toggle('help'); break; }
  }
  update(dt: number) {
    const k = (a: string) => (this.down.has(this.bind[a]) ? 1 : 0), P = this.g.player; let x = k('right') - k('left') + this.stick.x, y = k('forward') - k('back') + this.stick.y; P.run = this.down.has(this.bind.run) || Math.hypot(this.stick.x, this.stick.y) > 0.96;
    let pads: (Gamepad | null)[] = []; try { pads = navigator.getGamepads?.() ? [...navigator.getGamepads()] : []; } catch { /* blocked by permissions policy */ } const gp = pads.find((p) => p?.connected); if (gp) { this.padName = gp.id; const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : v); x += dz(gp.axes[0] ?? 0); y -= dz(gp.axes[1] ?? 0); const rx = dz(gp.axes[2] ?? 0), ry = dz(gp.axes[3] ?? 0); if (rx || ry) P.drag(rx * dt * 620, ry * dt * 520); const was = this.pad; const b = gp.buttons.map((q) => q.pressed); const hit = (i: number) => b[i] && !was[i]; if (this.g.ui.blocking) { if (hit(0)) this.g.ui.confirm(); } else { if (hit(0)) { this.pointer.set(0, 0); this.action('use'); } if (!b[0] && was[0]) this.release(); if (hit(1)) this.g.ui.escape(); if (hit(2)) { this.pointer.set(0, 0); this.action('inspect'); } if (hit(3)) { const i = VIEWS.findIndex((v) => v.id === P.view); if (!this.g.arcade.id) P.setView(VIEWS[(i + 1) % VIEWS.length].id); } if (hit(4)) this.action('slower'); if (hit(5)) this.action('faster'); if (hit(8)) this.action('graphs'); if (hit(9)) this.action('pause'); if (hit(12)) this.action('leverUp'); if (hit(13)) this.action('leverDown'); if (hit(14)) this.action('leverStop'); if (hit(15)) this.action('car'); if (b[7]) P.run = true; } this.pad = b; }
    P.move.x = Math.max(-1, Math.min(1, x)); P.move.y = Math.max(-1, Math.min(1, y)); if (this.g.ui.blocking) P.move = { x: 0, y: 0 }; if ((this.hoverT -= dt) < 0) { this.hoverT = 0.09; const show = !this.g.arcade.handsOff && !this.ptrs.size && !this.g.ui.blocking && (!this.touch || this.locked || !!gp); this.hover = show && Math.abs(this.aim().x) <= 1 ? this.g.world.pick(gp && !this.locked && this.pad.length && this.touch ? new THREE.Vector2(0, 0) : this.aim(), this.reach()) : null; this.g.world.setHighlight(this.hover?.act.press && !this.hover.act.part ? this.hover.obj : null); this.el.style.cursor = this.hover ? 'pointer' : 'grab'; }
  }
}
