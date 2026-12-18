import { Game } from './core/game';
import { BIOMES, CityId } from './world/biomes';
import { defaultSettings, Quality } from './core/settings';
import { loadBlenderAssets } from './models/assets';

const params = new URLSearchParams(location.search);
let city = (params.get('city') as CityId) || 'metro'; if (!BIOMES[city]) city = 'metro';
const seed = Number(params.get('seed')) || 1337 + Object.keys(BIOMES).indexOf(city) * 101;
const autostart = params.has('autostart') || params.has('city');

const pick = document.getElementById('citypick')!;
pick.innerHTML = (Object.keys(BIOMES) as CityId[]).map(c => `<button data-c="${c}" class="${c === city ? 'on' : ''}"><b>${BIOMES[c].name}</b><span>${BIOMES[c].tagline}</span></button>`).join('');
pick.addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; city = b.dataset.c as CityId; pick.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
const stored = JSON.parse(localStorage.getItem('skyshield.settings.v1') || '{}');
let quality: Quality = (params.get('q') as Quality) || stored.quality || defaultSettings().quality;
const qp = document.getElementById('qpick')!; qp.innerHTML = (['LOW', 'HIGH', 'ULTRA'] as Quality[]).map(q => `<button data-q="${q}" class="${q === quality ? 'on' : ''}">${q}</button>`).join('');
qp.addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; quality = b.dataset.q as Quality; qp.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });

const bar = document.querySelector('#bar i') as HTMLElement, msg = document.getElementById('msg')!, enter = document.getElementById('enter') as HTMLButtonElement;
const tick = () => new Promise<void>(r => requestAnimationFrame(() => setTimeout(r, 0)));

async function boot() {
  enter.disabled = true; enter.textContent = 'BUILDING…';
  if (params.get('city') !== city || (params.get('q') && params.get('q') !== quality)) {
    // rebuild through the URL so restart / reload keeps the same city
    if (params.get('city') && params.get('city') !== city) { location.search = `?city=${city}&q=${quality}`; return; }
  }
  stored.quality = quality; localStorage.setItem('skyshield.settings.v1', JSON.stringify({ ...defaultSettings(), ...stored, quality }));
  msg.textContent = 'Loading Blender assets'; const n = await loadBlenderAssets(); if (n) console.info(`Loaded ${n} Blender GLB assets`);
  const g = new Game(document.getElementById('app')!, city, seed);
  (window as any).game = g; // handy for debugging & automated tests
  try {
    await g.build(async (p, m) => { bar.style.width = `${Math.round(p * 100)}%`; msg.textContent = m; await tick(); });
  } catch (err) { msg.textContent = 'Failed to build world: ' + (err as Error).message; console.error(err); throw err; }
  g.audio.start(); g.start();
  document.getElementById('boot')!.classList.add('gone'); setTimeout(() => document.getElementById('boot')?.remove(), 900);
  try { await (screen.orientation as any)?.lock?.('landscape'); } catch { /* not supported outside fullscreen */ }
}
enter.addEventListener('click', () => { boot(); document.documentElement.requestFullscreen?.().catch(() => {}); });
if (autostart && params.has('autostart')) boot();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
