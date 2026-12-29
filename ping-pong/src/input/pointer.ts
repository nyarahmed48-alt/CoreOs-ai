export interface PointerSink {
  move(nx: number, ny: number): void;
  press(): void;
  release(): void;
  key(k: 'top' | 'chop' | 'hookL' | 'hookR'): void;
  pause(): void;
  skip(): void;
}

/** Fraction of the screen the paddle sits above a finger, so the hand never hides it. */
const TOUCH_LIFT = 0.13;

/** Mouse, touch, pen and keyboard, reduced to one pointer and a few actions. */
export class PointerInput {
  private keys = new Set<string>();
  private nx = 0.1; private ny = -0.25;
  private touchId: number | null = null;
  enabled = false;

  constructor(el: HTMLElement, private sink: PointerSink) {
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') { if (this.touchId !== null) return; this.touchId = e.pointerId; }
      if (e.button > 0) return;
      try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      this.at(e); sink.skip();
      if (this.enabled) sink.press();
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' || e.pointerId === this.touchId) this.at(e); });
    const up = (e: PointerEvent) => { if (e.pointerType === 'touch') { if (e.pointerId !== this.touchId) return; this.touchId = null; } sink.release(); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) sink.pause(); return; }
      if (!this.enabled) return;
      const map: Record<string, 'top' | 'chop' | 'hookL' | 'hookR'> = { Space: 'top', KeyX: 'chop', KeyQ: 'hookL', KeyE: 'hookR' };
      if (/^(Arrow|Space|Key[WASDXQE]$)/.test(e.code)) {
        if ((e.target as HTMLElement)?.closest?.('button, input, select')) return;
        e.preventDefault(); if (!e.repeat && map[e.code]) { sink.skip(); sink.key(map[e.code]); }
        this.keys.add(e.code);
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.touchId = null; sink.release(); });
  }

  private at(e: PointerEvent): void {
    const lift = e.pointerType === 'touch' ? TOUCH_LIFT * 2 : 0;
    this.nx = (e.clientX / innerWidth) * 2 - 1; this.ny = 1 - (e.clientY / innerHeight) * 2 + lift;
  }

  /** Call once per frame: applies held keys and republishes the pointer, since the camera moves under it. */
  update(dt: number): void {
    const k = this.keys, sp = 0.95 * dt;
    const dx = +(k.has('ArrowRight') || k.has('KeyD')) - +(k.has('ArrowLeft') || k.has('KeyA'));
    const dy = +(k.has('ArrowUp') || k.has('KeyW')) - +(k.has('ArrowDown') || k.has('KeyS'));
    if (dx || dy) { this.nx = Math.max(-0.9, Math.min(0.9, this.nx + dx * sp)); this.ny = Math.max(-0.8, Math.min(0.6, this.ny + dy * sp)); }
    this.sink.move(this.nx, this.ny);
  }
}
