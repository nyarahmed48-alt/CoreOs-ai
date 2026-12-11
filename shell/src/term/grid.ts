// The character-grid buffer. Every screen draws into this; the renderer
// turns it into DOM. Nothing outside the grid decides where pixels go, so
// everything snaps to 8x16 cells.

export const COLS = 80;
export const ROWS = 25;

/** The only four colours the shell uses. Index into PALETTE. */
export const enum Color {
  Black = 0,
  White = 1,
  Blue = 2,
  Gray = 3,
}

export const PALETTE = ['#000000', '#FFFFFF', '#0000AA', '#AAAAAA'] as const;

// Arabic, Arabic Supplement, Arabic Extended-A, Presentation Forms A/B.
const RTL_RE = /[֐-ࣿיִ-﷿ﹰ-﻿]/;

export function hasRtl(text: string): boolean {
  return RTL_RE.test(text);
}

export class Grid {
  readonly cols: number;
  readonly rows: number;
  readonly ch: string[];
  readonly fg: Uint8Array;
  readonly bg: Uint8Array;
  /**
   * Right-to-left segment id per cell, 0 for none. A write that contains
   * Arabic-script letters gets one id for all its cells, so the renderer
   * can draw the whole string as one shaped, bidi-ordered run.
   */
  readonly seg: Uint16Array;
  private nextSeg = 1;

  /** Cell where the blinking block cursor sits, or null for none. */
  cursor: { x: number; y: number } | null = null;

  constructor(cols = COLS, rows = ROWS) {
    this.cols = cols;
    this.rows = rows;
    const n = cols * rows;
    this.ch = new Array<string>(n).fill(' ');
    this.fg = new Uint8Array(n).fill(Color.White);
    this.bg = new Uint8Array(n).fill(Color.Black);
    this.seg = new Uint16Array(n);
  }

  clear(bg: Color = Color.Black, fg: Color = Color.White): void {
    this.ch.fill(' ');
    this.fg.fill(fg);
    this.bg.fill(bg);
    this.seg.fill(0);
    this.nextSeg = 1;
    this.cursor = null;
  }

  private inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.cols && y < this.rows;
  }

  /** Paint a rectangle with spaces in the given background colour. */
  fill(x: number, y: number, w: number, h: number, bg: Color, fg: Color = Color.White): void {
    for (let r = y; r < y + h; r++) {
      for (let c = x; c < x + w; c++) {
        if (!this.inside(c, r)) continue;
        const i = r * this.cols + c;
        this.ch[i] = ' ';
        this.bg[i] = bg;
        this.fg[i] = fg;
        this.seg[i] = 0;
      }
    }
  }

  /**
   * Write text starting at (x, y), one character per cell, clipped at the
   * right edge. Text is always stored in logical order; right-to-left text
   * is marked as one segment and laid out by the renderer.
   * Returns the number of cells written.
   */
  write(x: number, y: number, text: string, fg: Color = Color.White, bg?: Color): number {
    if (y < 0 || y >= this.rows) return 0;
    const chars = Array.from(text);
    const seg = hasRtl(text) ? this.nextSeg++ : 0;
    let n = 0;
    for (let k = 0; k < chars.length; k++) {
      const c = x + k;
      if (c < 0) continue;
      if (c >= this.cols) break;
      const i = y * this.cols + c;
      this.ch[i] = chars[k];
      this.fg[i] = fg;
      if (bg !== undefined) this.bg[i] = bg;
      this.seg[i] = seg;
      n++;
    }
    return n;
  }

  /** Width of text in cells (one per code point). */
  static width(text: string): number {
    return Array.from(text).length;
  }

  /** Write text so that its last cell ends at column xEnd (inclusive). */
  writeRight(xEnd: number, y: number, text: string, fg: Color = Color.White, bg?: Color): number {
    return this.write(xEnd - Grid.width(text) + 1, y, text, fg, bg);
  }

  /** Write text centred on the row (or within [x, x+w) if given). */
  writeCenter(y: number, text: string, fg: Color = Color.White, bg?: Color, x = 0, w = this.cols): number {
    return this.write(x + Math.floor((w - Grid.width(text)) / 2), y, text, fg, bg);
  }

  cellAt(x: number, y: number): { ch: string; fg: Color; bg: Color; seg: number } {
    const i = y * this.cols + x;
    return { ch: this.ch[i], fg: this.fg[i] as Color, bg: this.bg[i] as Color, seg: this.seg[i] };
  }

  /** Plain text of one row, for tests and debugging. */
  rowText(y: number): string {
    return this.ch.slice(y * this.cols, (y + 1) * this.cols).join('');
  }
}

/** A run of cells on one row that share colours and RTL segment. */
export interface Run {
  x: number;
  len: number;
  text: string;
  fg: Color;
  bg: Color;
  rtl: boolean;
}

/** Split a row into runs. The renderer turns each run into one span. */
export function rowRuns(g: Grid, y: number): Run[] {
  const runs: Run[] = [];
  const base = y * g.cols;
  let start = 0;
  for (let x = 1; x <= g.cols; x++) {
    const a = base + start;
    const b = base + x;
    const same =
      x < g.cols && g.fg[a] === g.fg[b] && g.bg[a] === g.bg[b] && g.seg[a] === g.seg[b];
    if (same) continue;
    runs.push({
      x: start,
      len: x - start,
      text: g.ch.slice(a, b).join(''),
      fg: g.fg[a] as Color,
      bg: g.bg[a] as Color,
      rtl: g.seg[a] !== 0,
    });
    start = x;
  }
  return runs;
}
