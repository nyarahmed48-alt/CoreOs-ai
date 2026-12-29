import '@fontsource-variable/anybody/wdth.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import './ui/style.css';
import { Game, PRESETS, type Quality } from './Game';
import { UI } from './ui/UI';

const params = new URLSearchParams(location.search);
const saved = (() => { try { return localStorage.getItem('burn-quality'); } catch { return null; } })();
const guess = (): Quality => { const small = matchMedia('(pointer: coarse)').matches; if (small) return (navigator.hardwareConcurrency || 4) >= 8 ? 'medium' : 'low'; return 'high'; };
const wanted = (params.get('q') ?? saved ?? guess()) as Quality;
const game = new Game(document.getElementById('c') as HTMLCanvasElement, Object.hasOwn(PRESETS, wanted) ? wanted : 'high');
const ui = new UI(document.getElementById('ui')!, game);
if (params.has('test') || params.has('debug')) (window as any).__game = game; // only for the scripts in tools/

game.init((p, s) => ui.loading(p, s)).then(() => {
  ui.ready();
  if (params.has('test')) { (window as any).__ready = true; return; }
  let last = performance.now();
  game.renderer.setAnimationLoop((now: number) => { const ms = Math.max(1, now - last); last = now; if (document.hidden) return; game.tick(ms); ui.update(); });
}).catch((e) => { console.error(e); ui.failed(e); });
