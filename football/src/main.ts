import './ui/styles.css';
import { Game } from './game/Game';

function boot(): void {
  const app = document.getElementById('app');
  if (!app) throw new Error('#app missing');
  const probe = document.createElement('canvas');
  if (!probe.getContext('webgl2')) {
    app.innerHTML = '<div style="padding:40px;font-family:sans-serif;color:#fff">PITCHCRAFT needs WebGL2. Please use a recent desktop browser.</div>';
    return;
  }
  const game = new Game(app);
  (window as unknown as { pitchcraft: Game }).pitchcraft = game;
  game.start();
  const loading = document.getElementById('loading');
  if (loading) {
    loading.style.opacity = '0';
    setTimeout(() => loading.remove(), 600);
  }
}

boot();
