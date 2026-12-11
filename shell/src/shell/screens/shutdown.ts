import { Color, Grid } from '../../term/grid';
import type { App, Screen } from '../app';

export class ShutdownScreen implements Screen {
  anyKey = true;
  private shownAt = performance.now();

  draw(g: Grid, app: App): void {
    const t = app.t;
    g.writeCenter(10, t.shutdown, Color.White);
    g.writeCenter(12, t.shutdownHint, Color.Gray);
    g.writeCenter(14, t.shutdownRestart, Color.Gray);
  }

  key(_k: unknown, app: App): void {
    if (performance.now() - this.shownAt < 500) return;
    app.restart();
  }
}
