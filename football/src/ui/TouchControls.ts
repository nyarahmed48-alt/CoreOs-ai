import type { Action, InputManager } from '../engine/Input';
import { h } from './dom';

function capture(el: HTMLElement, id: number): void {
  try {
    el.setPointerCapture(id);
  } catch {
    /* pointer already gone: capture is only an optimisation */
  }
}

interface ButtonSpec {
  cls: string;
  label: string;
  sub?: string;
  action?: Action;
  key?: string;
}

/**
 * On-screen controls for tablets / phones: a floating left joystick, a
 * gamepad-style action diamond, modifier buttons, a swipe area for skill
 * moves, and a top bar (pause, camera, replay, reset, fullscreen).
 * Everything feeds the same InputManager as keyboard and gamepad.
 */
export class TouchControls {
  readonly root = h('div', { class: 'touch-ui hidden' });
  private stickBase = h('div', { class: 'stick-base' });
  private stickKnob = h('div', { class: 'stick-knob' });
  private stickId: number | null = null;
  private origin = { x: 0, y: 0 };
  private swipe: { id: number; x: number; y: number; t: number } | null = null;
  enabled = false;

  constructor(parent: HTMLElement, private readonly input: InputManager) {
    parent.appendChild(this.root);
    this.build();
    const enable = (e: PointerEvent): void => {
      if (e.pointerType === 'touch' && !this.enabled) this.enable();
    };
    window.addEventListener('pointerdown', enable, true);
    if (navigator.maxTouchPoints > 0 && window.matchMedia('(pointer: coarse)').matches) this.enable();
  }

  private enable(): void {
    this.enabled = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('touch');
  }

  private build(): void {
    // left: floating joystick zone
    const stickZone = h('div', { class: 'stick-zone' }, this.stickBase);
    this.stickBase.appendChild(this.stickKnob);
    stickZone.addEventListener('pointerdown', (e) => this.stickDown(e, stickZone));
    stickZone.addEventListener('pointermove', (e) => this.stickMove(e));
    const end = (e: PointerEvent): void => this.stickUp(e);
    stickZone.addEventListener('pointerup', end);
    stickZone.addEventListener('pointercancel', end);

    // right: swipe area for skill moves (behind the buttons)
    const swipeZone = h('div', { class: 'swipe-zone' }, h('span', {}, 'swipe here for skills'));
    swipeZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      capture(swipeZone, e.pointerId);
      this.swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    });
    const swipeEnd = (e: PointerEvent): void => {
      const s = this.swipe;
      if (!s || s.id !== e.pointerId) return;
      this.swipe = null;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (Math.hypot(dx, dy) > 40 && performance.now() - s.t < 450) this.input.virtualFlick(dx, -dy);
    };
    swipeZone.addEventListener('pointerup', swipeEnd);
    swipeZone.addEventListener('pointercancel', () => { this.swipe = null; });

    const diamond: ButtonSpec[] = [
      { cls: 'b-through', label: 'THROUGH', sub: 'slide', action: 'through' },
      { cls: 'b-lob', label: 'LOB', sub: 'cross', action: 'lob' },
      { cls: 'b-shoot', label: 'SHOOT', sub: 'tackle', action: 'shoot' },
      { cls: 'b-pass', label: 'PASS', sub: 'switch', action: 'pass' },
    ];
    const mods: ButtonSpec[] = [
      { cls: 'b-mod b-switch', label: 'SWITCH', sub: 'player', action: 'switch' },
      { cls: 'b-mod', label: 'SKILL', action: 'skill' },
      { cls: 'b-mod', label: 'FINESSE', sub: 'contain', action: 'finesse' },
      { cls: 'b-mod', label: 'TRIVELA', action: 'trivela' },
    ];
    const thumbs: ButtonSpec[] = [
      { cls: 'b-defend', label: 'DEFEND', sub: 'auto-press', action: 'defend' },
      { cls: 'b-sprint', label: 'SPRINT', action: 'sprint' },
      { cls: 'b-jockey', label: 'JOCKEY', sub: 'shield', action: 'jockey' },
    ];
    const top: ButtonSpec[] = [
      { cls: 'b-top', label: '❚❚', action: 'pause' },
      { cls: 'b-top', label: 'CAM', action: 'camera' },
      { cls: 'b-top', label: 'REPLAY', action: 'replay' },
      { cls: 'b-top', label: 'RESET', action: 'reset' },
      { cls: 'b-top', label: 'BALL', key: 'KeyB' },
      { cls: 'b-top', label: 'KEEPER', key: 'KeyG' },
    ];
    const btn = (b: ButtonSpec): HTMLElement => {
      const el = h('div', { class: `tbtn ${b.cls}` }, h('b', {}, b.label), b.sub ? h('small', {}, b.sub) : null);
      const down = (e: PointerEvent): void => {
        e.preventDefault();
        e.stopPropagation();
        capture(el, e.pointerId);
        el.classList.add('on');
        if (b.action) this.input.setVirtual(b.action, true);
        if (b.key) this.input.setVirtualKey(b.key, true);
      };
      const up = (e: PointerEvent): void => {
        e.preventDefault();
        el.classList.remove('on');
        if (b.action) this.input.setVirtual(b.action, false);
        if (b.key) this.input.setVirtualKey(b.key, false);
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      return el;
    };
    const fs = h('div', { class: 'tbtn b-top' }, h('b', {}, '⛶'));
    fs.addEventListener('click', () => {
      const d = document as Document & { webkitFullscreenElement?: Element };
      try {
        if (d.fullscreenElement || d.webkitFullscreenElement) void document.exitFullscreen?.();
        else void document.documentElement.requestFullscreen?.().catch(() => undefined);
      } catch {
        /* fullscreen not allowed in this frame */
      }
    });

    this.root.append(
      stickZone, swipeZone,
      h('div', { class: 't-diamond' }, diamond.map(btn)),
      h('div', { class: 't-mods' }, mods.map(btn)),
      h('div', { class: 't-thumbs' }, thumbs.map(btn)),
      h('div', { class: 't-top' }, top.map(btn), fs),
    );
  }

  private stickDown(e: PointerEvent, zone: HTMLElement): void {
    e.preventDefault();
    if (this.stickId !== null) return;
    this.stickId = e.pointerId;
    capture(zone, e.pointerId);
    const r = zone.getBoundingClientRect();
    this.origin = { x: e.clientX, y: e.clientY };
    this.stickBase.style.left = `${e.clientX - r.left}px`;
    this.stickBase.style.top = `${e.clientY - r.top}px`;
    this.stickBase.classList.add('active');
    this.stickMove(e);
  }

  private stickMove(e: PointerEvent): void {
    if (e.pointerId !== this.stickId) return;
    e.preventDefault();
    const R = 64;
    let dx = e.clientX - this.origin.x, dy = e.clientY - this.origin.y;
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx = (dx / len) * R;
      dy = (dy / len) * R;
    }
    this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    // small dead zone, full deflection at the rim
    const m = Math.min(1, len / R);
    const mag = m < 0.12 ? 0 : (m - 0.12) / 0.88;
    const a = Math.atan2(dy, dx);
    this.input.virtualMove.set(Math.cos(a) * mag, -Math.sin(a) * mag);
  }

  private stickUp(e: PointerEvent): void {
    if (e.pointerId !== this.stickId) return;
    this.stickId = null;
    this.input.virtualMove.set(0, 0);
    this.stickKnob.style.transform = '';
    this.stickBase.classList.remove('active');
  }
}
