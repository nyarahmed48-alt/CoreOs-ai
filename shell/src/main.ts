import '@fontsource/vt323/latin-400.css';
import '@fontsource/noto-kufi-arabic/arabic-700.css';
import './style.css';

import { App, keyFromEvent } from './shell/app';
import { Renderer } from './term/render';
import { openStore } from './storage/kv';
import { LANGS, type Lang } from './i18n/strings';
import { BootScreen } from './shell/screens/boot';

async function main(): Promise<void> {
  const root = document.getElementById('screen')!;
  const store = await openStore();
  const app = new App(store);

  const saved = await store.get<Lang>('lang').catch(() => undefined);
  if (saved && LANGS.includes(saved)) {
    app.lang = saved;
    document.documentElement.lang = saved;
  }

  app.renderer = new Renderer(root, app.grid);
  app.bootScreen = () => new BootScreen(store.durable);
  app.restart();

  // Fonts arrive after first paint; re-measure so the grid stays exact.
  document.fonts?.ready.then(() => app.renderer.resize());
  window.addEventListener('resize', () => app.renderer.resize());
  window.addEventListener('online', () => app.redraw());
  window.addEventListener('offline', () => app.redraw());
  // Keep the clock in the title bar current.
  window.setInterval(() => app.redraw(), 30_000);

  window.addEventListener('keydown', (e) => {
    if (e.repeat && app.top?.anyKey) return;
    const k = keyFromEvent(e);
    if (!k) return;
    e.preventDefault();
    app.handleKey(k);
  });

  root.addEventListener('pointerdown', (e) => {
    const cell = app.renderer.cellFromPoint(e.clientX, e.clientY);
    if (cell) app.handleClick(cell.x, cell.y);
  });
  root.focus();

  // Anything that escapes a screen ends on the STOP screen, not a blank page.
  window.addEventListener('error', (e) => app.crash(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => app.crash(e.reason));

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

void main();
