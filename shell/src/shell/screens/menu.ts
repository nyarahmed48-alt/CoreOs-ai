import { Color, Grid } from '../../term/grid';
import type { App, Key, Screen } from '../app';
import { Choose } from '../../ui/choose';
import { box, statusBar, titleBar, wrap, writeStart } from '../../ui/draw';
import { LANG_NAMES } from '../../i18n/strings';
import { STOPS } from '../stop';
import { AboutScreen } from './about';
import { NotInstalledScreen } from './placeholder';
import { ShutdownScreen } from './shutdown';

const MENU_X = 4;
const MENU_Y = 5;
const MENU_W = 36;

export class MenuScreen implements Screen {
  private menu = new Choose([], (i, app) => this.open(i, app));

  private open(i: number, app: App): void {
    const name = app.t.items[i];
    switch (i) {
      case 0: case 1: case 2: case 3:
        app.push(new NotInstalledScreen(name));
        break;
      case 4:
        app.push(new AboutScreen());
        break;
      case 5:
        app.reset(new ShutdownScreen());
        break;
    }
  }

  draw(g: Grid, app: App): void {
    const t = app.t;
    this.menu.items = t.items;
    titleBar(g, app, t.menuTitle);

    writeStart(g, app, MENU_X, 3, t.choose, Color.White);
    const mx = app.rtl ? g.cols - MENU_X - MENU_W : MENU_X;
    this.menu.draw(g, app, mx, MENU_Y, MENU_W);

    // Description of the selected item, gray, under the list.
    wrap(t.hints[this.menu.sel], MENU_W - 2).forEach((line, i) =>
      writeStart(g, app, MENU_X + 2, MENU_Y + t.items.length + 2 + i, line, Color.Gray));

    // System panel on the far side.
    const bw = 30;
    const bx = app.rtl ? MENU_X : g.cols - MENU_X - bw;
    box(g, bx, MENU_Y - 1, bw, 8, 'single', Color.Gray);
    g.write(bx + 2, MENU_Y - 1, ' System ', Color.Gray);
    const info: [string, string][] = [
      ['Version', '0.1.0'],
      ['Screen', '80x25 text'],
      ['Storage', app.store.durable ? 'IndexedDB' : 'memory only'],
      ['Language', LANG_NAMES[app.lang]],
      ['Network', navigator.onLine ? 'online' : 'offline'],
    ];
    info.forEach(([k, v], i) => {
      g.write(bx + 2, MENU_Y + 1 + i, k.padEnd(9), Color.Gray);
      g.write(bx + 12, MENU_Y + 1 + i, v, Color.White);
    });

    statusBar(g, app, [
      { label: '↑↓', text: t.keyMove, key: { kind: 'down' } },
      { label: 'Enter', text: t.keySelect, key: { kind: 'enter' } },
      { label: '1-6', text: '', key: { kind: 'enter' } },
      { label: 'F2', text: t.keyLang, key: { kind: 'fn', n: 2 } },
    ]);
  }

  key(k: Key, app: App): void {
    if (k.kind === 'fn' && k.n === 9) {
      app.stop(STOPS.PRINTER_NOT_FOUND);
      return;
    }
    this.menu.key(k, app);
  }
}
