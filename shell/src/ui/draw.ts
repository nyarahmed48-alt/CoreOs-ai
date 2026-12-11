// Shared drawing pieces: title bar, status bar with clickable keys, boxes.
// All of them mirror for right-to-left languages.

import { Color, Grid } from '../term/grid';
import type { App, Key } from '../shell/app';

export const BOX = {
  single: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│' },
  double: { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
};

export function box(
  g: Grid, x: number, y: number, w: number, h: number,
  style: keyof typeof BOX = 'single', fg: Color = Color.White, bg: Color = Color.Black,
): void {
  const b = BOX[style];
  g.fill(x, y, w, h, bg, fg);
  g.write(x, y, b.tl + b.h.repeat(w - 2) + b.tr, fg, bg);
  for (let r = y + 1; r < y + h - 1; r++) {
    g.write(x, r, b.v, fg, bg);
    g.write(x + w - 1, r, b.v, fg, bg);
  }
  g.write(x, y + h - 1, b.bl + b.h.repeat(w - 2) + b.br, fg, bg);
}

/** Write at a column measured from the reading-start edge (left in EN, right in AR/KU). */
export function writeStart(g: Grid, app: App, col: number, y: number, text: string, fg = Color.White, bg?: Color): void {
  if (app.rtl) g.writeRight(g.cols - 1 - col, y, text, fg, bg);
  else g.write(col, y, text, fg, bg);
}

/** Row 0: product name on the start side, clock on the end side; row 1: rule. */
export function titleBar(g: Grid, app: App, title: string): void {
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  writeStart(g, app, 1, 0, title, Color.White);
  if (app.rtl) g.write(1, 0, clock, Color.Gray);
  else g.writeRight(g.cols - 2, 0, clock, Color.Gray);
  g.write(0, 1, '═'.repeat(g.cols), Color.Gray);
}

export interface KeyHint {
  label: string; // e.g. "Esc"
  text: string; // e.g. "Back"
  key: Key; // what tapping it sends
}

/**
 * Bottom row: gray key hints. Each hint is a hotspot, so on a tablet you
 * tap "Esc Back" instead of hunting for an Esc key.
 */
export function statusBar(g: Grid, app: App, hints: KeyHint[]): void {
  const y = g.rows - 1;
  g.write(0, y - 1, '─'.repeat(g.cols), Color.Gray);
  const parts = hints.map((h) => ({ h, s: h.text ? `${h.label} ${h.text}` : h.label }));
  if (app.rtl) {
    let x = g.cols - 2;
    for (const { h, s } of parts) {
      const w = writeHint(g, x - Grid.width(s) + 1, y, h, true);
      app.hotspot({ x: x - w + 1, y, w, run: () => app.handleKey(h.key) });
      x -= w + 3;
    }
  } else {
    let x = 1;
    for (const { h } of parts) {
      const w = writeHint(g, x, y, h);
      app.hotspot({ x, y, w, run: () => app.handleKey(h.key) });
      x += w + 3;
    }
  }
}

function writeHint(g: Grid, x: number, y: number, h: KeyHint, rtl = false): number {
  const lw = Grid.width(h.label);
  const tw = Grid.width(h.text);
  if (rtl) {
    // Read right to left: key label on the right, its meaning to the left.
    g.write(x, y, h.text, Color.Gray);
    g.write(x + tw + (tw ? 1 : 0), y, h.label, Color.White);
  } else {
    g.write(x, y, h.label, Color.White);
    if (tw) g.write(x + lw + 1, y, h.text, Color.Gray);
  }
  return lw + (tw ? 1 + tw : 0);
}

/** Word-wrap text to a width in cells. */
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    if (Grid.width(line) + Grid.width(word) + (line ? 1 : 0) > width) {
      if (line) out.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) out.push(line);
  return out;
}
