export type Quality = 'LOW' | 'HIGH' | 'ULTRA';
export type NpcMode = 'ENABLED' | 'DISABLED' | 'HYBRID' | 'CINEMATIC';
export type Weather = 'CLEAR' | 'OVERCAST' | 'RAIN' | 'STORM' | 'FOG' | 'DUST';

export interface QualityProfile {
  pixelRatioMax: number; shadows: boolean; shadowMap: number; particles: number; debris: number;
  bloom: boolean; post: boolean; pedestrians: number; cars: number; drawDistance: number; lodDistance: number; pip: boolean;
}

export const QUALITY: Record<Quality, QualityProfile> = {
  LOW:   { pixelRatioMax: 1.3, shadows: false, shadowMap: 1024, particles: 3000,  debris: 160,  bloom: false, post: false, pedestrians: 120, cars: 140, drawDistance: 9000,  lodDistance: 550,  pip: false },
  HIGH:  { pixelRatioMax: 1.5, shadows: true,  shadowMap: 2048, particles: 12000, debris: 600,  bloom: true,  post: true,  pedestrians: 450, cars: 300, drawDistance: 16000, lodDistance: 900,  pip: true },
  ULTRA: { pixelRatioMax: 2.0, shadows: true,  shadowMap: 4096, particles: 22000, debris: 1100, bloom: true,  post: true,  pedestrians: 750, cars: 450, drawDistance: 24000, lodDistance: 1400, pip: true },
};

export interface Settings {
  quality: Quality; npc: NpcMode; timeOfDay: number; weather: Weather; uiScale: number;
  dynamicRes: boolean; rerouting: boolean; autoDirector: boolean; volume: number; pip: boolean;
  panelW: number; panelRight: boolean; panelOpen: boolean; radarOpen: boolean;
  /** emergency vehicles per station */ fleet: Record<'fire' | 'ladder' | 'police' | 'ems' | 'dot' | 'utility' | 'engineer', number>; svcHighlight: boolean; autoRebuild: boolean; autoSirens: boolean;
  fleetV: number; /** 1 = quality chosen under the two-mode menu */ modeV: number; autoEngineers: boolean; brightness: number;
  /** aircraft per base */ air: Record<'firehelo' | 'airtanker' | 'medevac' | 'policeheli' | 'gunship' | 'fighter', number>; army: Record<'tank' | 'ifv', number>;
}

/** Phone-sized screen in either direction (tablets and desktops have a longer short side). */
export const isPhone = () => Math.min(innerWidth, innerHeight) < 560 && Math.max(innerWidth, innerHeight) < 1100;

export const defaultSettings = (): Settings => ({
  quality: detectQuality(), npc: 'ENABLED', timeOfDay: -1, weather: 'CLEAR', uiScale: 1,
  dynamicRes: true, rerouting: true, autoDirector: false, volume: 0.8, pip: false,
  panelW: 340, panelRight: false, panelOpen: innerWidth >= 900 && !isPhone(), radarOpen: true,
  fleet: { fire: 4, ladder: 2, police: 4, ems: 6, dot: 8, utility: 4, engineer: 3 }, svcHighlight: true, autoRebuild: true, autoSirens: true,
  fleetV: 2, modeV: 1, autoEngineers: true, brightness: 1, air: { firehelo: 3, airtanker: 2, medevac: 2, policeheli: 1, gunship: 2, fighter: 2 }, army: { tank: 3, ifv: 4 },
});

/** The two player-facing modes. ULTRA stays available in SYSTEM for strong computers. */
export const MODES: { q: Quality; icon: string; name: string; note: string }[] = [
  { q: 'LOW', icon: '📱', name: 'Normal phone', note: 'Loads fastest · smooth · simpler look' },
  { q: 'HIGH', icon: '🚀', name: 'High performance', note: 'Shadows, reflections, glow · strong phones, tablets, computers' },
];

export function detectQuality(): Quality {
  if (isPhone()) return 'LOW';
  const mobile = /Android|iPad|iPhone|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // iPads report themselves as Macs
  const mem = (navigator as any).deviceMemory ?? 8;
  if (mobile) return mem >= 8 ? 'HIGH' : 'LOW';
  return 'HIGH';
}

/** Storage that never throws (sandboxed frames may block or lack it). */
export const store = {
  get<T>(k: string, fallback: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
export const BOOT_KEY = 'skyshield.boot.v1';
/** Rebuild the world for another city/seed/quality: plain #name routing + an in-page reload (query strings don't survive the host frame). */
export function relaunch(city: string, o: { seed?: number; load?: boolean } = {}) {
  store.set(BOOT_KEY, { city, seed: o.seed, load: !!o.load, autostart: true });
  if (location.hash !== '#' + city) location.hash = city;
  location.reload();
}
