import { Color, Grid } from '../../term/grid';
import type { App, Key, Screen } from '../app';
import { writeStart } from '../../ui/draw';
import { MenuScreen } from './menu';

export const VERSION = '0.1.0';

// "CoreOs" in block characters, 5 rows; O is wider so it never reads as zero.
const GLYPHS: Record<string, string[]> = {
  C: [' ████ ', '██    ', '██    ', '██    ', ' ████ '],
  o: ['      ', ' ████ ', '██  ██', '██  ██', ' ████ '],
  r: ['      ', '██ ██ ', '███   ', '██    ', '██    '],
  e: ['      ', ' ████ ', '██████', '██    ', ' ████ '],
  O: [' ██████ ', '██    ██', '██    ██', '██    ██', ' ██████ '],
  s: ['      ', ' ████ ', '███   ', '  ███ ', '████  '],
};

export function logoLines(word = 'CoreOs'): string[] {
  const rows = ['', '', '', '', ''];
  for (const ch of word) {
    const gl = GLYPHS[ch];
    for (let r = 0; r < 5; r++) rows[r] += (rows[r] ? ' ' : '') + gl[r];
  }
  return rows;
}

const MEM_KB = 640;

export class BootScreen implements Screen {
  anyKey = true;
  private mem = 0;
  private lines = 0;
  private timer: number | undefined;

  constructor(private storageOk: boolean) {}

  private get done(): boolean {
    return this.mem >= MEM_KB && this.lines >= 4;
  }

  start(app: App): void {
    // Count memory up, then reveal one check line at a time.
    this.timer = window.setInterval(() => {
      if (this.mem < MEM_KB) this.mem = Math.min(MEM_KB, this.mem + 32);
      else if (this.lines < 4) this.lines++;
      else this.stopTimer();
      app.redraw();
    }, 45);
  }

  private stopTimer(): void {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    this.timer = undefined;
  }

  leave(): void {
    this.stopTimer();
  }

  draw(g: Grid, app: App): void {
    const t = app.t;
    if (this.timer === undefined && !this.done) this.start(app);

    logoLines().forEach((line, i) => g.writeCenter(2 + i, line, Color.White));
    g.writeCenter(8, `CoreOs Shell  ${VERSION}`, Color.Gray);

    const mem = String(this.mem).padStart(6, '0') + 'K';
    const memLine = `${t.memTest}: ${mem}${this.mem >= MEM_KB ? ' ' + t.ok : ''}`;
    writeStart(g, app, 4, 11, memLine, Color.White);

    for (let i = 0; i < this.lines; i++) {
      const y = 13 + i;
      const label = t.bootLines[i];
      const failed = i === 2 && !this.storageOk;
      const status = failed ? t.failed : t.ok;
      if (app.rtl) {
        g.writeRight(g.cols - 5, y, label, Color.Gray);
        g.write(4, y, status, failed ? Color.Gray : Color.White);
        const dotsFrom = 4 + Grid.width(status) + 1;
        const dotsTo = g.cols - 5 - Grid.width(label) - 1;
        if (dotsTo > dotsFrom) g.write(dotsFrom, y, '.'.repeat(dotsTo - dotsFrom), Color.Gray);
      } else {
        g.write(4, y, label, Color.Gray);
        const statusX = g.cols - 5 - Grid.width(status) + 1;
        g.write(statusX, y, status, failed ? Color.Gray : Color.White);
        const dotsFrom = 4 + Grid.width(label) + 1;
        if (statusX - 1 > dotsFrom) g.write(dotsFrom, y, '.'.repeat(statusX - 1 - dotsFrom), Color.Gray);
      }
    }

    if (this.done) {
      const msg = t.pressAnyKey;
      if (app.rtl) {
        g.writeRight(g.cols - 5, 20, msg, Color.White);
        g.cursor = { x: g.cols - 5 - Grid.width(msg) - 1, y: 20 };
      } else {
        g.write(4, 20, msg, Color.White);
        g.cursor = { x: 4 + Grid.width(msg) + 1, y: 20 };
      }
    }
  }

  key(_k: Key, app: App): void {
    if (!this.done) {
      // First key skips the checks; the next one continues.
      this.mem = MEM_KB;
      this.lines = 4;
      this.stopTimer();
      app.redraw();
      return;
    }
    app.reset(new MenuScreen());
  }
}
