export type Quality = 'LOW' | 'HIGH' | 'ULTRA';
export type NpcMode = 'ENABLED' | 'DISABLED' | 'HYBRID' | 'CINEMATIC';
export type Weather = 'CLEAR' | 'OVERCAST' | 'RAIN' | 'STORM' | 'FOG' | 'DUST';

export interface QualityProfile {
  pixelRatioMax: number; shadows: boolean; shadowMap: number; particles: number; debris: number;
  bloom: boolean; post: boolean; pedestrians: number; cars: number; drawDistance: number; lodDistance: number; pip: boolean;
}

export const QUALITY: Record<Quality, QualityProfile> = {
  LOW:   { pixelRatioMax: 1.0, shadows: false, shadowMap: 1024, particles: 4000,  debris: 250,  bloom: false, post: false, pedestrians: 220, cars: 160, drawDistance: 9000,  lodDistance: 550,  pip: false },
  HIGH:  { pixelRatioMax: 1.5, shadows: true,  shadowMap: 2048, particles: 9000,  debris: 600,  bloom: true,  post: true,  pedestrians: 450, cars: 300, drawDistance: 16000, lodDistance: 900,  pip: true },
  ULTRA: { pixelRatioMax: 2.0, shadows: true,  shadowMap: 4096, particles: 16000, debris: 1100, bloom: true,  post: true,  pedestrians: 750, cars: 450, drawDistance: 24000, lodDistance: 1400, pip: true },
};

export interface Settings {
  quality: Quality; npc: NpcMode; timeOfDay: number; weather: Weather; uiScale: number;
  dynamicRes: boolean; rerouting: boolean; autoDirector: boolean; volume: number; pip: boolean;
}

export const defaultSettings = (): Settings => ({
  quality: detectQuality(), npc: 'ENABLED', timeOfDay: -1, weather: 'CLEAR', uiScale: 1,
  dynamicRes: true, rerouting: true, autoDirector: false, volume: 0.8, pip: false,
});

function detectQuality(): Quality {
  const mobile = /Android|iPad|iPhone|Mobile/i.test(navigator.userAgent);
  const mem = (navigator as any).deviceMemory ?? 8;
  if (mobile) return mem >= 8 ? 'HIGH' : 'LOW';
  return 'HIGH';
}
