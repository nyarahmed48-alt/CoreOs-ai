import './ui/style.css';
import { Game } from './game/game';
import { UI } from './ui/ui';

const canvas = document.getElementById('view') as HTMLCanvasElement, boot = document.getElementById('boot')!;
function start() {
  let game: Game;
  try { game = new Game(canvas); } catch (e) { console.warn(e); boot.textContent = 'This simulator needs WebGL 2. Please turn on hardware acceleration or try another browser.'; return; }
  game.ui = new UI(game, document.getElementById('ui')!); const size = () => game.world.resize(innerWidth, innerHeight); size(); addEventListener('resize', size);
  const loop = (t: number) => { game.frame(t); requestAnimationFrame(loop); };
  game.menu(); requestAnimationFrame((t) => { loop(t); boot.remove(); });
  const keep = () => { if (game.mode !== 'menu') game.saveGame('auto'); };
  addEventListener('pagehide', keep); document.addEventListener('visibilitychange', () => { game.audio.sleep(document.hidden); if (document.hidden) keep(); }); // phones often close a tab without pagehide
  document.addEventListener('gesturestart', (e) => e.preventDefault()); canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  if (import.meta.env.DEV || location.hash === '#dev') (window as unknown as { game: Game }).game = game;
}
// Let the loading text paint before the building is generated.
requestAnimationFrame(() => setTimeout(start, 20));
