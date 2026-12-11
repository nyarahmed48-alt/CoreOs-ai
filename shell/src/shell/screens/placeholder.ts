import { Color, Grid } from '../../term/grid';
import type { App, Key, Screen } from '../app';
import { box, statusBar, titleBar, wrap } from '../../ui/draw';

/** Stand-in for apps that arrive in the next build. */
export class NotInstalledScreen implements Screen {
  constructor(private name: string) {}

  draw(g: Grid, app: App): void {
    const t = app.t;
    titleBar(g, app, `${t.menuTitle} - ${this.name}`);
    const w = 50;
    const x = Math.floor((g.cols - w) / 2);
    box(g, x, 8, w, 7, 'double');
    g.writeCenter(8, ` ${this.name} `, Color.White, Color.Black, x, w);
    const body = [...wrap(t.notYet, w - 6), ...wrap(t.notYetHint, w - 6)];
    body.forEach((line, i) => g.writeCenter(10 + i, line, i === 0 ? Color.White : Color.Gray, Color.Black, x, w));
    statusBar(g, app, [{ label: 'Esc', text: t.keyBack, key: { kind: 'back' } }]);
  }

  key(k: Key, app: App): void {
    if (k.kind === 'back' || k.kind === 'enter') app.pop();
  }

  click(_x: number, _y: number, app: App): void {
    app.pop();
  }
}
