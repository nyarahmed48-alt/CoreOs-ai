import * as THREE from 'three';

export type Action =
  | 'pass' | 'shoot' | 'through' | 'lob'
  | 'sprint' | 'jockey' | 'skill' | 'finesse' | 'trivela'
  | 'pause' | 'camera' | 'legend' | 'reset' | 'replay' | 'mute' | 'defend' | 'switch';

const KEYMAP: Record<string, Action> = {
  KeyJ: 'pass', KeyK: 'shoot', KeyL: 'through', KeyI: 'lob',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jockey',
  KeyQ: 'skill', KeyE: 'finesse', KeyF: 'trivela',
  Escape: 'pause', KeyP: 'pause', KeyC: 'camera', KeyH: 'legend',
  KeyR: 'reset', KeyV: 'replay', KeyM: 'mute', KeyX: 'defend', KeyZ: 'switch', Tab: 'switch',
};

/** Standard Gamepad mapping (https://w3c.github.io/gamepad/#remapping). */
const PADMAP: Partial<Record<number, Action>> = {
  0: 'pass', 1: 'shoot', 2: 'lob', 3: 'through',
  4: 'skill', 5: 'finesse', 6: 'jockey', 7: 'sprint',
  8: 'camera', 9: 'pause', 10: 'trivela', 11: 'defend',
  12: 'replay', 13: 'reset',
};

const ALL_ACTIONS: Action[] = ['pass', 'shoot', 'through', 'lob', 'sprint', 'jockey', 'skill', 'finesse', 'trivela', 'pause', 'camera', 'legend', 'reset', 'replay', 'mute', 'defend', 'switch'];

/**
 * Merges keyboard, mouse and gamepad into one action model. Edges are latched
 * between fixed ticks so a tap shorter than one tick is never lost.
 */
export class InputManager {
  /** left stick / WASD, x = screen right, y = screen up, magnitude 0..1 */
  readonly move = new THREE.Vector2();
  /** right stick, used for skill-move flicks */
  readonly rightStick = new THREE.Vector2();
  readonly mouseNdc = new THREE.Vector2();
  mouseDown = false;
  mouseDelta = new THREE.Vector2();
  wheel = 0;
  lastDevice: 'keyboard' | 'gamepad' = 'keyboard';
  /** set false while menus own the keyboard */
  enabled = true;

  private keys = new Set<string>();
  /** on-screen touch controls */
  private virtualDown = new Set<Action>();
  readonly virtualMove = new THREE.Vector2();
  private down = new Map<Action, boolean>();
  private prevDown = new Map<Action, boolean>();
  private pressLatch = new Set<Action>();
  private releaseLatch = new Set<Action>();
  private pressedNow = new Set<Action>();
  private releasedNow = new Set<Action>();
  private holdStart = new Map<Action, number>();
  private padDown = new Set<Action>();
  private time = 0;
  private flickLatched = false;
  private flickDir = new THREE.Vector2();
  private flickReady = false;
  private keyboardMove = new THREE.Vector2();

  constructor(private readonly element: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.keys.clear());
    // pointer events cover mouse and touch (drag-to-orbit replays on tablets)
    const pointers = new Map<number, { x: number; y: number }>();
    element.addEventListener('pointermove', (e) => {
      const r = element.getBoundingClientRect();
      if (e.pointerType === 'mouse') this.mouseNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const prev = pointers.get(e.pointerId);
      if (prev && this.mouseDown) {
        if (pointers.size === 2) {
          // pinch zoom: compare distance to the other pointer
          const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
          if (other) {
            const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
            this.wheel += (d0 - d1) * 0.03;
          }
        } else {
          this.mouseDelta.x += e.clientX - prev.x;
          this.mouseDelta.y += e.clientY - prev.y;
        }
      }
      if (prev) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    element.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.mouseDown = true;
    });
    const up = (e: PointerEvent): void => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) this.mouseDown = false;
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    element.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.lastDevice = 'keyboard';
    this.keys.add(e.code);
    const a = KEYMAP[e.code];
    if (a) this.pressLatch.add(a);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    const a = KEYMAP[e.code];
    if (a) this.releaseLatch.add(a);
  };

  private keyboardActionDown(a: Action): boolean {
    for (const [code, act] of Object.entries(KEYMAP)) if (act === a && this.keys.has(code)) return true;
    return false;
  }

  /** Called once per fixed tick before any consumer reads input. */
  poll(dt: number): void {
    this.time += dt;
    this.pressedNow.clear();
    this.releasedNow.clear();

    // Keyboard movement.
    const kx = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const ky = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    this.keyboardMove.set(kx, ky);
    if (this.keyboardMove.lengthSq() > 1) this.keyboardMove.normalize();

    // Gamepad.
    this.padDown.clear();
    this.rightStick.set(0, 0);
    let padMove: THREE.Vector2 | null = null;
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const dz = (v: number): number => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
      const lx = dz(pad.axes[0] ?? 0), ly = dz(pad.axes[1] ?? 0);
      const rx = dz(pad.axes[2] ?? 0), ry = dz(pad.axes[3] ?? 0);
      let dpx = 0, dpy = 0;
      if (pad.buttons[14]?.pressed) dpx -= 1;
      if (pad.buttons[15]?.pressed) dpx += 1;
      padMove = new THREE.Vector2(lx + dpx, -ly + dpy);
      if (padMove.lengthSq() > 1) padMove.normalize();
      this.rightStick.set(rx, -ry);
      pad.buttons.forEach((b, i) => {
        const a = PADMAP[i];
        if (a && (b.pressed || b.value > 0.5)) this.padDown.add(a);
      });
      if (padMove.lengthSq() > 0.01 || this.padDown.size > 0 || this.rightStick.lengthSq() > 0.01) this.lastDevice = 'gamepad';
      break;
    }

    if (!this.enabled) {
      this.move.set(0, 0);
    } else if (this.virtualMove.lengthSq() > 0.0001) {
      this.move.copy(this.virtualMove);
      if (this.move.lengthSq() > 1) this.move.normalize();
    } else if (padMove && padMove.lengthSq() > 0.0001) {
      this.move.copy(padMove);
    } else {
      this.move.copy(this.keyboardMove);
    }

    for (const a of ALL_ACTIONS) {
      const isDown = this.keyboardActionDown(a) || this.padDown.has(a) || this.virtualDown.has(a);
      const was = this.prevDown.get(a) ?? false;
      let pressed = (isDown && !was) || this.pressLatch.has(a);
      let released = (!isDown && was) || (this.releaseLatch.has(a) && !isDown);
      if (this.pressLatch.has(a) && this.releaseLatch.has(a) && !isDown && !was) {
        // tapped between ticks: report both
        pressed = true;
        released = true;
      }
      if (pressed) {
        this.pressedNow.add(a);
        this.holdStart.set(a, this.time);
      }
      if (released) this.releasedNow.add(a);
      this.down.set(a, isDown);
      this.prevDown.set(a, isDown);
    }
    this.pressLatch.clear();
    this.releaseLatch.clear();

    // Right-stick flick detection (gamepad skill moves).
    const rs = this.rightStick.length();
    if (this.touchFlickPending) {
      this.touchFlickPending = false;
      return;
    }
    this.flickReady = false;
    if (rs > 0.85 && !this.flickLatched) {
      this.flickLatched = true;
      this.flickDir.copy(this.rightStick).normalize();
      this.flickReady = true;
    } else if (rs < 0.3) {
      this.flickLatched = false;
    }
  }

  /** Touch button state (edges are latched like keyboard events). */
  setVirtual(a: Action, down: boolean): void {
    this.lastDevice = 'gamepad';
    if (down) {
      if (!this.virtualDown.has(a)) this.pressLatch.add(a);
      this.virtualDown.add(a);
    } else if (this.virtualDown.has(a)) {
      this.virtualDown.delete(a);
      this.releaseLatch.add(a);
    }
  }

  /** Touch swipe → same path as a right-stick flick (skill moves). */
  virtualFlick(x: number, y: number): void {
    this.lastDevice = 'gamepad';
    this.flickDir.set(x, y).normalize();
    this.flickReady = true;
    this.flickLatched = true;
    this.touchFlickPending = true;
  }
  private touchFlickPending = false;

  /** Simulate a raw key (training hotkeys such as B / G) from a touch button. */
  setVirtualKey(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  isDown(a: Action): boolean {
    return this.enabled && (this.down.get(a) ?? false);
  }
  pressed(a: Action): boolean {
    return this.enabled && this.pressedNow.has(a);
  }
  released(a: Action): boolean {
    return this.enabled && this.releasedNow.has(a);
  }
  /** Seconds the action has been held (0 if up). */
  holdTime(a: Action): number {
    if (!this.down.get(a) && !this.releasedNow.has(a)) return 0;
    return this.time - (this.holdStart.get(a) ?? this.time);
  }
  /** Seconds since the press of an action that was just released. */
  releasedHold(a: Action): number {
    return this.time - (this.holdStart.get(a) ?? this.time);
  }
  consumeFlick(): THREE.Vector2 | null {
    if (!this.flickReady) return null;
    this.flickReady = false;
    return this.flickDir.clone();
  }
  consumeMouseDelta(): THREE.Vector2 {
    const d = this.mouseDelta.clone();
    this.mouseDelta.set(0, 0);
    return d;
  }
  consumeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }
  /** Raw key check used by menus / free-kick fine aim. */
  key(code: string): boolean {
    return this.keys.has(code);
  }
  clearEdges(): void {
    this.pressLatch.clear();
    this.releaseLatch.clear();
    this.pressedNow.clear();
    this.releasedNow.clear();
  }
}
