import './ui/style.css';
import { App } from './game/app';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;

async function start(): Promise<void> {
  ui.innerHTML = '<div class="load"><h2>Night Rally</h2><p>Setting up the arena</p></div>';
  // Sponsor boards and the table are painted with the web font, so it has to be ready first.
  await Promise.race([document.fonts.load('800 40px "Archivo Variable"'), new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined);
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  try {
    const app = new App(canvas);
    app.run();
    if (location.hash === '#debug') (window as unknown as { game: App }).game = app;
  } catch (e) {
    console.error(e);
    ui.innerHTML = '<div class="load"><h2>3D graphics are not available</h2><p>Night Rally needs WebGL 2. Turn on hardware acceleration in your browser settings, or open the game in a current version of Chrome, Edge, Firefox or Safari.</p></div>';
  }
}
void start();
