// The screen manager: a stack of screens, keyboard and pointer input,
// language, and the STOP crash path.

import { Grid } from '../term/grid';
import type { Renderer } from '../term/render';
import { LANGS, STRINGS, isRtlLang, type Lang, type Strings } from '../i18n/strings';
import { STOPS, type StopInfo } from './stop';
import type { Store } from '../storage/kv';

export type Key =
  | { kind: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back' | 'tab' | 'backspace' | 'home' | 'end' }
  | { kind: 'digit'; n: number }
  | { kind: 'char'; ch: string }
  | { kind: 'fn'; n: number };

export interface Hotspot {
  x: number;
  y: number;
  w: number;
  h?: number;
  run: () => void;
}

export interface Screen {
  /** Paint the whole screen into the grid. Called after every change. */
  draw(g: Grid, app: App): void;
  key?(k: Key, app: App): void;
  /** A tap or click on a cell that no hotspot claimed. */
  click?(x: number, y: number, app: App): void;
  /** Screens that react to any key (boot, STOP) set this. */
  anyKey?: boolean;
  leave?(): void;
}

export class App {
  readonly grid = new Grid();
  private stack: Screen[] = [];
  private hotspots: Hotspot[] = [];
  lang: Lang = 'en';
  renderer!: Renderer;
  /** Builds the first screen; used again when restarting after a STOP. */
  bootScreen!: () => Screen;

  constructor(readonly store: Store) {}

  get t(): Strings {
    return STRINGS[this.lang];
  }
  get rtl(): boolean {
    return isRtlLang(this.lang);
  }
  get top(): Screen | undefined {
    return this.stack[this.stack.length - 1];
  }

  push(s: Screen): void {
    this.stack.push(s);
    this.redraw();
  }
  pop(): void {
    if (this.stack.length > 1) this.stack.pop()?.leave?.();
    this.redraw();
  }
  /** Replace the whole stack with one screen. */
  reset(s: Screen): void {
    for (const old of this.stack) old.leave?.();
    this.stack = [s];
    this.redraw();
  }

  restart(): void {
    this.reset(this.bootScreen());
  }

  async setLang(lang: Lang): Promise<void> {
    this.lang = lang;
    document.documentElement.lang = lang;
    this.redraw();
    await this.store.set('lang', lang);
  }

  cycleLang(): void {
    void this.setLang(LANGS[(LANGS.indexOf(this.lang) + 1) % LANGS.length]);
  }

  /** Show the STOP screen. Imported lazily to keep app.ts free of screens. */
  stop(info: StopInfo): void {
    void import('./screens/stop').then(({ StopScreen }) => this.reset(new StopScreen(info)));
  }

  /** Register a clickable area for this frame (status-bar keys, menu rows). */
  hotspot(h: Hotspot): void {
    this.hotspots.push(h);
  }

  redraw(): void {
    const s = this.top;
    if (!s) return;
    this.hotspots = [];
    this.grid.clear();
    try {
      s.draw(this.grid, this);
    } catch (err) {
      this.crash(err);
      return;
    }
    this.renderer?.draw();
  }

  crash(err: unknown): void {
    console.error(err);
    const msg = err instanceof Error ? err.message : String(err);
    this.stop({ ...STOPS.UNEXPECTED, detail: msg.slice(0, 70) });
  }

  handleKey(k: Key): void {
    const s = this.top;
    if (!s) return;
    // F2 cycles language everywhere except screens that eat every key.
    if (!s.anyKey && k.kind === 'fn' && k.n === 2) {
      this.cycleLang();
      return;
    }
    try {
      s.key?.(k, this);
    } catch (err) {
      this.crash(err);
    }
  }

  handleClick(x: number, y: number): void {
    const s = this.top;
    if (!s) return;
    try {
      for (const h of this.hotspots) {
        if (x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + (h.h ?? 1)) {
          h.run();
          return;
        }
      }
      if (s.anyKey) s.key?.({ kind: 'enter' }, this);
      else s.click?.(x, y, this);
    } catch (err) {
      this.crash(err);
    }
  }
}

/** Translate a DOM keyboard event; null for keys the shell ignores. */
export function keyFromEvent(e: KeyboardEvent): Key | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (e.key) {
    case 'ArrowUp': return { kind: 'up' };
    case 'ArrowDown': return { kind: 'down' };
    case 'ArrowLeft': return { kind: 'left' };
    case 'ArrowRight': return { kind: 'right' };
    case 'Enter': return { kind: 'enter' };
    case 'Escape': return { kind: 'back' };
    case 'Tab': return { kind: 'tab' };
    case 'Backspace': return { kind: 'backspace' };
    case 'Home': return { kind: 'home' };
    case 'End': return { kind: 'end' };
  }
  const fn = /^F(\d{1,2})$/.exec(e.key);
  if (fn) return { kind: 'fn', n: Number(fn[1]) };
  const d = digitValue(e.key);
  if (d >= 1 && d <= 9) return { kind: 'digit', n: d };
  if (e.key.length === 1 || Array.from(e.key).length === 1) return { kind: 'char', ch: e.key };
  return null;
}

/** 1-9 from Latin, Arabic-Indic (١) or Eastern Arabic/Persian (۱) digits; -1 otherwise. */
export function digitValue(ch: string): number {
  if (ch.length !== 1) return -1;
  const c = ch.charCodeAt(0);
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x660 && c <= 0x669) return c - 0x660;
  if (c >= 0x6f0 && c <= 0x6f9) return c - 0x6f0;
  return -1;
}
