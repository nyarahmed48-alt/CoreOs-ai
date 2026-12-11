// The CHOOSE menu: numbered items, a solid blue bar on the selected one.
// The shell's main menu uses it, and so will CoreScript's CHOOSE keyword.

import { Color, Grid } from '../term/grid';
import type { App, Key } from '../shell/app';

export class Choose {
  sel = 0;

  constructor(
    public items: string[],
    private onPick: (index: number, app: App) => void,
    private onBack?: (app: App) => void,
  ) {}

  /** Draw items as rows starting at (x, y), each bar `w` cells wide. */
  draw(g: Grid, app: App, x: number, y: number, w: number): void {
    this.items.forEach((label, i) => {
      const row = y + i;
      const on = i === this.sel;
      const fg = Color.White;
      const bg = on ? Color.Blue : Color.Black;
      g.fill(x, row, w, 1, bg, fg);
      const num = i < 9 ? `${i + 1}.` : '  ';
      if (app.rtl) {
        // Mirrored: number on the right edge, label to its left.
        g.writeRight(x + w - 3, row, num, fg, bg);
        g.writeRight(x + w - 3 - Grid.width(num) - 1, row, label, fg, bg);
      } else {
        g.write(x + 2, row, num, fg, bg);
        g.write(x + 2 + Grid.width(num) + 1, row, label, fg, bg);
      }
      app.hotspot({ x, y: row, w, run: () => this.pick(i, app) });
    });
  }

  private pick(i: number, app: App): void {
    this.sel = i;
    app.redraw();
    this.onPick(i, app);
  }

  /** Returns true if the key was handled. */
  key(k: Key, app: App): boolean {
    const n = this.items.length;
    switch (k.kind) {
      case 'up':
        this.sel = (this.sel - 1 + n) % n;
        break;
      case 'down':
      case 'tab':
        this.sel = (this.sel + 1) % n;
        break;
      case 'home':
        this.sel = 0;
        break;
      case 'end':
        this.sel = n - 1;
        break;
      case 'enter':
        this.pick(this.sel, app);
        return true;
      case 'digit':
        if (k.n > n) return false;
        this.pick(k.n - 1, app);
        return true;
      case 'back':
        if (!this.onBack) return false;
        this.onBack(app);
        return true;
      default:
        return false;
    }
    app.redraw();
    return true;
  }
}
