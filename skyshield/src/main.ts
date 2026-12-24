import { Game } from './core/game';
import { BIOMES, CityId } from './world/biomes';
import { defaultSettings, detectQuality, MODES, Quality, store, BOOT_KEY, relaunch } from './core/settings';
import { loadBlenderAssets } from './models/assets';

// Routing: #city (artifact-safe), with ?city=&q=&seed=&autostart kept for local dev and automated tests.
const params = new URLSearchParams(location.search);
const boot = store.get<{ city?: string; seed?: number; load?: boolean; autostart?: boolean }>(BOOT_KEY, {}); store.del(BOOT_KEY);
const hot = (window as any).claude?.hot;
const hashCity = location.hash.slice(1);
let city = ((BIOMES as any)[hashCity] ? hashCity : params.get('city') || boot.city || 'metro') as CityId; if (!BIOMES[city]) city = 'metro';
const seedFor = (c: CityId) => 1337 + Object.keys(BIOMES).indexOf(c) * 101;
let seed = Number(params.get('seed')) || boot.seed || seedFor(city);

const pick = document.getElementById('citypick')!;
pick.innerHTML = (Object.keys(BIOMES) as CityId[]).map(c => `<button data-c="${c}" class="${c === city ? 'on' : ''}"><b>${BIOMES[c].name}</b><span>${BIOMES[c].tagline}</span></button>`).join('');
pick.addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; city = b.dataset.c as CityId; seed = seedFor(city); pick.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
const stored = store.get<any>('skyshield.settings.v1', {});
if (stored.quality && !stored.modeV) stored.quality = detectQuality(); // saved before the two modes existed: pick the right one for this device
stored.modeV = 1;
let quality: Quality = (params.get('q') as Quality) || stored.quality || defaultSettings().quality;
const qp = document.getElementById('qpick')!; qp.innerHTML = MODES.map(m => `<button data-q="${m.q}" class="${m.q === quality || (m.q === 'HIGH' && quality === 'ULTRA') ? 'on' : ''}"><b>${m.icon} ${m.name}</b><span>${m.note}</span></button>`).join('');
qp.addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; quality = b.dataset.q as Quality; qp.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });

const bar = document.querySelector('#bar i') as HTMLElement, msg = document.getElementById('msg')!, enter = document.getElementById('enter') as HTMLButtonElement;
const tick = () => new Promise<void>(r => requestAnimationFrame(() => setTimeout(r, 0)));
let started = false;

async function start(snapshot?: any) {
  if (started) return; started = true;
  if (snapshot?.city && (BIOMES as any)[snapshot.city]) { city = snapshot.city; seed = snapshot.seed ?? seedFor(city); }
  enter.disabled = true; enter.textContent = 'BUILDING…';
  store.set('skyshield.settings.v1', { ...defaultSettings(), ...stored, quality });
  if (location.hash !== '#' + city) history.replaceState(null, '', '#' + city);
  msg.textContent = 'Loading Blender assets'; const n = await loadBlenderAssets(); if (n) console.info(`Loaded ${n} Blender GLB assets`);
  const g = new Game(document.getElementById('app')!, city, seed);
  (window as any).game = g; // handy for debugging & automated tests
  try {
    await g.build(async (p, m) => { bar.style.width = `${Math.round(p * 100)}%`; msg.textContent = m; await tick(); });
  } catch (err) { msg.textContent = 'Failed to build world: ' + (err as Error).message; console.error(err); throw err; }
  if (snapshot?.city) g.applySave(snapshot); else if (boot.load) g.load(true);
  hot?.snapshot?.(() => g.saveData()); // a republish reloads the page: keep the city's damage state
  g.start(); setTimeout(() => g.audio.start(), 400); // sound is synthesised: show the city first
  // audio contexts may start suspended without a gesture (e.g. auto-restored sessions)
  addEventListener('pointerdown', () => g.audio.start(), { once: true });
  document.getElementById('boot')!.classList.add('gone'); setTimeout(() => document.getElementById('boot')?.remove(), 900);
}
// iOS Safari ignores user-scalable=no: stop its page zoom so pinches reach the game camera
document.addEventListener('gesturestart', e => e.preventDefault());
enter.addEventListener('click', () => { start(); document.documentElement.requestFullscreen?.().catch(() => {}); });
addEventListener('hashchange', () => { const c = location.hash.slice(1); if ((BIOMES as any)[c] && c !== city && started) relaunch(c); });
const begin = (data: any) => { if (data?.city) start(data); else if (params.has('autostart') || boot.autostart) start(); };
if (hot?.ready) hot.ready(begin); else begin(hot?.data ?? {});
if ('serviceWorker' in navigator && location.protocol === 'https:' && !hot) navigator.serviceWorker.register('./sw.js').catch(() => {});
