import { Color, Grid } from '../../term/grid';
import type { App, Screen } from '../app';
import { formatStop, hex, LAYER_NAMES, type StopInfo } from '../stop';
import { writeStart } from '../../ui/draw';

/** Blue crash screen. Any key restarts the shell from the boot screen. */
export class StopScreen implements Screen {
  anyKey = true;
  private shownAt = performance.now();

  constructor(private info: StopInfo) {}

  draw(g: Grid, app: App): void {
    const t = app.t;
    const s = this.info;
    g.clear(Color.Blue, Color.White);

    writeStart(g, app, 2, 2, formatStop(s), Color.White);
    writeStart(g, app, 2, 5, t.stopIntro, Color.White);

    writeStart(g, app, 2, 7, t.stopWhat, Color.White);
    s.hint[app.lang].forEach((line, i) => writeStart(g, app, 4, 8 + i, line, Color.White));

    writeStart(g, app, 2, 12, t.stopTech, Color.White);
    const tech = [
      `Code    CORE-${hex(s.code)}`,
      `Layer   ${s.layer} (${LAYER_NAMES[s.layer]})`,
      ...(s.detail ? [`Detail  ${s.detail}`] : []),
    ];
    tech.forEach((line, i) => writeStart(g, app, 4, 13 + i, line, Color.White));

    const msg = t.stopRestart;
    writeStart(g, app, 2, 21, msg, Color.White);
    const w = Grid.width(msg);
    g.cursor = app.rtl ? { x: g.cols - 3 - w - 1, y: 21 } : { x: 2 + w + 1, y: 21 };
  }

  key(_k: unknown, app: App): void {
    // Ignore the keypress that caused the crash and accidental key repeat.
    if (performance.now() - this.shownAt < 500) return;
    app.restart();
  }
}
