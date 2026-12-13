// Turns the Grid into DOM: one div per row, one span per run of cells that
// share colours. Every span has a fixed width of (cells x cell width), so
// text snaps to the grid whatever font actually loaded.

import { Grid, PALETTE, rowRuns, type Run } from './grid';
import { glyphImage, isGraphic } from './glyphs';

export const CELL_W = 8;
export const CELL_H = 16;

const LATIN_FONT = '"Px437 IBM VGA 8x16", "VT323", monospace';
const RTL_FONT = '"Noto Kufi Arabic", "Px437 IBM VGA 8x16", "VT323", sans-serif';
/** Kufi is taller than a VGA cell; this keeps its marks inside 16 rows. */
const RTL_SIZE = 0.72;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Pick the scale: the largest whole number that fits the window, so each
 * font pixel is an exact block of device pixels. Below 1x (small phones)
 * we fall back to a fractional fit; there is no sharper option there.
 */
export function pickScale(winW: number, winH: number, cols: number, rows: number, dpr = 1): number {
  const fit = Math.min(winW / (cols * CELL_W), winH / (rows * CELL_H));
  // Work in device pixels so 1.5x / 2x / 3x screens still get whole multiples.
  const device = Math.floor(fit * dpr);
  if (device >= 1) return device / dpr;
  // Too small for 1x: shrink in steps of 1/8 so every cell is still a whole
  // number of pixels and rows and borders stay lined up.
  return Math.max(1, Math.floor(fit * 8)) / 8;
}

export class Renderer {
  private root: HTMLElement;
  private rowsEl: HTMLDivElement[] = [];
  private rowCache: string[] = [];
  private cursorEl: HTMLDivElement;
  private scale = 1;
  private latinSpacing = 0;
  private measureCtx: CanvasRenderingContext2D | null;
  private rtlWidthCache = new Map<string, number>();

  constructor(root: HTMLElement, private grid: Grid) {
    this.root = root;
    root.innerHTML = '';
    for (let y = 0; y < grid.rows; y++) {
      const row = document.createElement('div');
      row.className = 'row';
      root.appendChild(row);
      this.rowsEl.push(row);
      this.rowCache.push('');
    }
    this.cursorEl = document.createElement('div');
    this.cursorEl.className = 'cursor';
    root.appendChild(this.cursorEl);
    this.measureCtx = document.createElement('canvas').getContext('2d');
    this.resize();
  }

  get cellW(): number {
    return CELL_W * this.scale;
  }
  get cellH(): number {
    return CELL_H * this.scale;
  }

  /** Recompute scale and font spacing; call on resize and when fonts load. */
  resize(): void {
    const g = this.grid;
    this.scale = pickScale(window.innerWidth, window.innerHeight, g.cols, g.rows, window.devicePixelRatio || 1);
    const fontPx = CELL_H * this.scale;
    const st = this.root.style;
    st.setProperty('--cw', `${this.cellW}px`);
    st.setProperty('--ch', `${this.cellH}px`);
    st.setProperty('--fs', `${fontPx}px`);
    st.setProperty('--rtl-fs', `${fontPx * RTL_SIZE}px`);
    st.width = `${this.cellW * g.cols}px`;
    st.height = `${this.cellH * g.rows}px`;

    // Px437 advances exactly half an em. VT323 and system monospace do not,
    // so measure the font that loaded and correct with letter-spacing.
    if (this.measureCtx) {
      this.measureCtx.font = `${fontPx}px ${LATIN_FONT}`;
      let adv = this.measureCtx.measureText('M'.repeat(20)).width / 20;
      // A narrow fallback font (VT323) is enlarged, up to 25%, to fill the
      // cell; Px437 measures exactly one cell and is left alone.
      const grow = Math.min(1.25, Math.max(1, this.cellW / adv));
      st.setProperty('--fs', `${fontPx * grow}px`);
      adv *= grow;
      this.latinSpacing = this.cellW - adv;
      st.setProperty('--ls', `${this.latinSpacing}px`);
    }
    this.rtlWidthCache.clear();
    this.rowCache.fill('');
    this.draw();
  }

  private rtlWidth(text: string): number {
    let w = this.rtlWidthCache.get(text);
    if (w === undefined) {
      if (!this.measureCtx) return 0;
      this.measureCtx.font = `700 ${CELL_H * this.scale * RTL_SIZE}px ${RTL_FONT}`;
      w = this.measureCtx.measureText(text).width;
      this.rtlWidthCache.set(text, w);
    }
    return w;
  }

  /** Redraw rows that changed since the last draw. */
  draw(): void {
    const g = this.grid;
    const cw = this.cellW;
    for (let y = 0; y < g.rows; y++) {
      let html = '';
      for (const r of rowRuns(g, y)) {
        const w = r.len * cw;
        const style = `width:${w}px;color:${PALETTE[r.fg]};background:${PALETTE[r.bg]}`;
        if (r.rtl) {
          // Trim the cell padding so shaping sees only the words, then fit
          // the shaped string into its cells (shrink only, never stretch).
          const text = r.text.trim();
          const natural = this.rtlWidth(text);
          const fit = natural > w && natural > 0 ? `transform:scaleX(${(w / natural).toFixed(4)})` : '';
          html += `<span class="a" dir="rtl" style="${style}"><span style="${fit}">${esc(text)}</span></span>`;
        } else {
          html += this.latinRun(r);
        }
      }
      if (html !== this.rowCache[y]) {
        this.rowsEl[y].innerHTML = html;
        this.rowCache[y] = html;
      }
    }
    const c = g.cursor;
    if (c) {
      this.cursorEl.style.display = 'block';
      this.cursorEl.style.transform = `translate(${c.x * cw}px, ${c.y * this.cellH}px)`;
    } else {
      this.cursorEl.style.display = 'none';
    }
  }

  /**
   * A left-to-right run, split so box-drawing and block characters become
   * pixel-drawn cells and everything else stays text.
   */
  private latinRun(r: Run): string {
    const cw = this.cellW;
    const fg = PALETTE[r.fg];
    const bg = PALETTE[r.bg];
    const chars = Array.from(r.text);
    let html = '';
    let i = 0;
    while (i < chars.length) {
      let j = i + 1;
      if (isGraphic(chars[i])) {
        while (j < chars.length && chars[j] === chars[i]) j++;
        html +=
          `<span style="width:${(j - i) * cw}px;background:${bg} ${glyphImage(chars[i], fg)} ` +
          `0 0/${cw}px ${this.cellH}px repeat-x"></span>`;
      } else {
        while (j < chars.length && !isGraphic(chars[j])) j++;
        const text = chars.slice(i, j).join('');
        html += `<span style="width:${(j - i) * cw}px;color:${fg};background:${bg}">${esc(text)}</span>`;
      }
      i = j;
    }
    return html;
  }

  /** Map a pointer position to a grid cell. */
  cellFromPoint(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.root.getBoundingClientRect();
    const x = Math.floor((clientX - rect.left) / this.cellW);
    const y = Math.floor((clientY - rect.top) / this.cellH);
    if (x < 0 || y < 0 || x >= this.grid.cols || y >= this.grid.rows) return null;
    return { x, y };
  }
}
