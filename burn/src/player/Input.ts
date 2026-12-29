/** Keyboard, mouse and touch folded into one state. */
export class Input {
  move = { x: 0, y: 0 }; lookX = 0; lookY = 0; zoom = 0; primary = false; secondary = false; jump = false; sprint = false; touch = matchMedia('(pointer: coarse)').matches; enabled = false; wantLock = true; /** a tap or click that was not a drag, in pixels */ onTap?: (x: number, y: number) => void; onTouchMode?: (touch: boolean) => void; private down = new Map<number, { x: number; y: number; t: number }>();
  private keys = new Set<string>(); private stick: { id: number; x: number; y: number } | null = null; private look = new Map<number, { x: number; y: number }>(); private drag = false; private pinch = 0; stickMove = { x: 0, y: 0 };
  onStick?: (s: { x: number; y: number; dx: number; dy: number } | null) => void; onKey?: (k: string) => void;

  /** Tablets with a mouse or keyboard case switch between the two on the fly. */
  private mode(t: boolean) { if (this.touch !== t) { this.touch = t; this.onTouchMode?.(t); } }
  constructor(el: HTMLElement) {
    addEventListener('pointerdown', (e) => this.mode(e.pointerType !== 'mouse'), { capture: true }); for (const n of ['gesturestart', 'gesturechange']) document.addEventListener(n, (e) => e.preventDefault());
    addEventListener('keydown', (e) => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if (e.code === 'Space' && this.enabled && !(e.target as HTMLElement).closest('button')) e.preventDefault(); this.keys.add(e.code); if (!e.repeat) { if (e.code === 'KeyF') this.tapped = true; this.onKey?.(e.code); } }); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.primary = this.secondary = false; });
    el.addEventListener('mousedown', (e) => { if (!this.enabled || this.touch) return; if (this.wantLock && document.pointerLockElement !== el) { Promise.resolve(el.requestPointerLock?.()).catch(() => { this.wantLock = false; }); return; } if (this.wantLock) { if (e.button === 0) this.primary = this.tapped = true; if (e.button === 2) this.secondary = true; } else { this.drag = true; this.down.set(-1, { x: e.clientX, y: e.clientY, t: e.timeStamp }); } });
    addEventListener('mouseup', (e) => { this.tap(-1, e.clientX, e.clientY, e.timeStamp); this.primary = this.secondary = this.drag = false; }); el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => { if (!this.enabled) return; if (document.pointerLockElement === el || this.drag) { this.lookX += e.movementX * (this.drag ? -0.6 : 1); this.lookY += e.movementY * (this.drag ? -0.6 : 1); } });
    el.addEventListener('wheel', (e) => { this.zoom += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    el.addEventListener('touchstart', (e) => { if (!this.enabled) return; for (const t of e.changedTouches) { this.down.set(t.identifier, { x: t.clientX, y: t.clientY, t: e.timeStamp }); if (this.wantLock && t.clientX < innerWidth * 0.42 && !this.stick) { this.stick = { id: t.identifier, x: t.clientX, y: t.clientY }; this.onStick?.({ x: t.clientX, y: t.clientY, dx: 0, dy: 0 }); } else this.look.set(t.identifier, { x: t.clientX, y: t.clientY }); } e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (this.stick?.id === t.identifier) { let dx = t.clientX - this.stick.x, dy = t.clientY - this.stick.y; const l = Math.hypot(dx, dy), R = 52; if (l > R) { dx *= R / l; dy *= R / l; } this.stickMove = { x: dx / R, y: dy / R }; this.onStick?.({ x: this.stick.x, y: this.stick.y, dx, dy }); }
        else { const p = this.look.get(t.identifier); if (p) { if (this.look.size === 1) { const k = this.wantLock ? 2.1 : -1.1; this.lookX += (t.clientX - p.x) * k; this.lookY += (t.clientY - p.y) * k; } p.x = t.clientX; p.y = t.clientY; } }
      }
      if (this.look.size === 2) { const [a, b] = [...this.look.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (this.pinch) this.zoom += (this.pinch - d) * 0.03; this.pinch = d; } e.preventDefault();
    }, { passive: false });
    const end = (e: TouchEvent) => { for (const t of e.changedTouches) { if (e.type === 'touchend' && this.pinch === 0) this.tap(t.identifier, t.clientX, t.clientY, e.timeStamp); else this.down.delete(t.identifier); if (this.stick?.id === t.identifier) { this.stick = null; this.stickMove = { x: 0, y: 0 }; this.onStick?.(null); } this.look.delete(t.identifier); } this.pinch = 0; }; el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  }
  private tap(id: number, x: number, y: number, t: number) { const d = this.down.get(id); this.down.delete(id); if (d && this.enabled && t - d.t < 320 && Math.hypot(x - d.x, y - d.y) < 12) this.onTap?.(x, y); }
  poll() { const k = this.keys, a = (p: string[], n: string[]) => (p.some((x) => k.has(x)) ? 1 : 0) - (n.some((x) => k.has(x)) ? 1 : 0); this.move.x = a(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']) + this.stickMove.x; this.move.y = a(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) + this.stickMove.y; this.jump = k.has('Space') || this.jumpBtn; this.sprint = k.has('ShiftLeft') || Math.hypot(this.stickMove.x, this.stickMove.y) > 0.96; }
  /** set by a press so one shorter than a frame still counts; the game clears it */ tapped = false;
  jumpBtn = false; get ignite() { return this.enabled && (this.primary || this.igniteBtn || this.keys.has('KeyF')); } igniteBtn = false; get water() { return this.enabled && (this.secondary || this.waterBtn || this.keys.has('KeyE')); } waterBtn = false;
  take() { const o = { x: this.lookX, y: this.lookY, zoom: this.zoom }; this.lookX = this.lookY = this.zoom = 0; return o; }
  release() { this.keys.clear(); this.primary = this.secondary = false; if (document.pointerLockElement) document.exitPointerLock(); }
}
