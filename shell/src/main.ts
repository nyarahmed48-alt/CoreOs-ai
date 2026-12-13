import '@fontsource/vt323/latin-400.css';
import '@fontsource/noto-kufi-arabic/arabic-700.css';
import './style.css';

import { App, keyFromEvent } from './shell/app';
import { Renderer } from './term/render';
import { MemoryStore, openStore } from './storage/kv';
import { LANGS, type Lang } from './i18n/strings';
import { BootScreen } from './shell/screens/boot';

async function main(): Promise<void> {
  const root = document.getElementById('screen')!;
  const store = await openStore().catch(() => new MemoryStore());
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
  try {
    root.focus();
  } catch {
    /* previews may block focus; a tap or click focuses it */
  }

  // Anything that escapes a screen ends on the STOP screen, not a blank page.
  window.addEventListener('error', (e) => app.crash(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => app.crash(e.reason));

  // Offline cache. Locked-down previews and file:// pages refuse service
  // workers, sometimes by throwing; the shell must run there anyway.
  try {
    if (import.meta.env.PROD && location.protocol.startsWith('http') && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  } catch {
    /* no offline cache here; the page itself still works */
  }
}

void main();
