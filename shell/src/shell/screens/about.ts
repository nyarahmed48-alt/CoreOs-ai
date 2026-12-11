import { Color, Grid } from '../../term/grid';
import type { App, Key, Screen } from '../app';
import { logoLines, VERSION } from './boot';
import { statusBar, titleBar } from '../../ui/draw';
import { STOPS } from '../stop';

function vgaFontLoaded(): boolean {
  try {
    return document.fonts.check('16px "Px437 IBM VGA 8x16"') &&
      [...document.fonts].some((f) => f.family.includes('Px437') && f.status === 'loaded');
  } catch {
    return false;
  }
}

export class AboutScreen implements Screen {
  draw(g: Grid, app: App): void {
    const t = app.t;
    titleBar(g, app, `${t.menuTitle} - ${t.items[4]}`);

    logoLines().forEach((line, i) => g.write(4, 3 + i, line, Color.White));
    g.write(48, 4, `CoreOs Shell ${VERSION}`, Color.White);
    g.write(48, 5, 'Text-mode shell for shops', Color.Gray);
    g.write(48, 6, 'and the CoreScript language.', Color.Gray);

    const vga = vgaFontLoaded();
    const lines: [string, Color][] = [
      ['Fonts', Color.White],
      ['  Px437 IBM VGA 8x16' + (vga ? '' : '   (not installed - using VT323)'), vga ? Color.White : Color.Gray],
      ['    The Ultimate Oldschool PC Font Pack, by VileR', Color.Gray],
      ['    https://int10h.org/oldschool-pc-fonts/', Color.Gray],
      ['    Licence: CC BY-SA 4.0', Color.Gray],
      ['    https://creativecommons.org/licenses/by-sa/4.0/', Color.Gray],
      ['  VT323, by Peter Hull - SIL Open Font License 1.1', Color.Gray],
      ['  Noto Kufi Arabic, by Google - SIL Open Font License 1.1', Color.Gray],
      ['', Color.Gray],
      ['(c) 2026 CoreOs. Works offline: everything is stored on this device.', Color.Gray],
    ];
    lines.forEach(([s, c], i) => g.write(4, 10 + i, s, c));

    statusBar(g, app, [
      { label: 'Esc', text: t.keyBack, key: { kind: 'back' } },
      { label: 'F9', text: 'STOP test', key: { kind: 'fn', n: 9 } },
      { label: 'F2', text: t.keyLang, key: { kind: 'fn', n: 2 } },
    ]);
  }

  key(k: Key, app: App): void {
    if (k.kind === 'back' || k.kind === 'enter') app.pop();
    else if (k.kind === 'fn' && k.n === 9) app.stop(STOPS.PRINTER_NOT_FOUND);
  }
}
