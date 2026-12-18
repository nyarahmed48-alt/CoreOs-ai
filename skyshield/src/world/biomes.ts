import type { FacadeStyle } from './textures';

export type CityId = 'metro' | 'desert' | 'port' | 'industrial' | 'european' | 'suburb';

export interface Biome {
  id: CityId; name: string; tagline: string;
  N: number; block: number; road: number; hwLanes: number;
  ground: string; groundVar: number; sidewalk: number; fogTint: number; haze: number;
  /** returns [minH, maxH] for a lot at normalised distance d (0 centre .. 1 edge) */
  heights: (d: number) => [number, number];
  styles: [FacadeStyle, number][];
  lotsPerSide: [number, number]; coverage: number;
  towerChance: number; roundChance: number;
  trees: 'deciduous' | 'palm' | 'mixed' | 'none'; treeDensity: number;
  river?: boolean; sea?: boolean; refinery?: boolean; domes?: boolean; minarets?: boolean; houses?: boolean; ringRoad?: boolean; cranes?: boolean; coolingTowers?: boolean;
  sun: number; // default hour
}

export const BIOMES: Record<CityId, Biome> = {
  metro: {
    id: 'metro', name: 'Meridian Metro', tagline: 'Glass financial core, river bridges, central park',
    N: 12, block: 92, road: 20, hwLanes: 6, ground: '#4d5a3c', groundVar: 1, sidewalk: 0xa8a69f, fogTint: 0x9fb3c8, haze: 1,
    heights: d => d < 0.25 ? [90, 290] : d < 0.5 ? [40, 140] : [14, 60],
    styles: [['glass', 4], ['glassGreen', 2], ['concrete', 3], ['brick', 2]], lotsPerSide: [2, 3], coverage: 0.72,
    towerChance: 0.55, roundChance: 0.12, trees: 'deciduous', treeDensity: 0.6, river: true, sun: 16.2,
  },
  desert: {
    id: 'desert', name: 'Qasr al-Rimal', tagline: 'Sandstone density, minarets, palm boulevards, dust haze',
    N: 12, block: 84, road: 22, hwLanes: 6, ground: '#b89a6c', groundVar: 1.4, sidewalk: 0xc9b89a, fogTint: 0xd8c09a, haze: 1.8,
    heights: d => d < 0.2 ? [60, 170] : d < 0.55 ? [14, 42] : [8, 24],
    styles: [['sandstone', 5], ['whiteRender', 3], ['concrete', 1], ['glass', 1]], lotsPerSide: [2, 3], coverage: 0.8,
    towerChance: 0.3, roundChance: 0.15, trees: 'palm', treeDensity: 0.5, minarets: true, domes: true, sun: 15.8,
  },
  port: {
    id: 'port', name: 'Port Halvard', tagline: 'Container terminals, waterfront towers, coastal highway',
    N: 12, block: 90, road: 20, hwLanes: 6, ground: '#56603f', groundVar: 1, sidewalk: 0xa9a7a0, fogTint: 0xa9bccb, haze: 1.2,
    heights: d => d < 0.3 ? [50, 180] : [12, 55],
    styles: [['glass', 3], ['whiteRender', 3], ['concrete', 3], ['brick', 1]], lotsPerSide: [2, 3], coverage: 0.7,
    towerChance: 0.4, roundChance: 0.2, trees: 'mixed', treeDensity: 0.4, sea: true, cranes: true, sun: 16.9,
  },
  industrial: {
    id: 'industrial', name: 'Ferrovia Energy Hub', tagline: 'Refineries, cooling towers, pipelines, rail yards',
    N: 11, block: 100, road: 22, hwLanes: 6, ground: '#5d5a4a', groundVar: 1.2, sidewalk: 0x9a978d, fogTint: 0xc9a77a, haze: 2.2,
    heights: d => d < 0.3 ? [24, 90] : [8, 26],
    styles: [['industrial', 5], ['concrete', 3], ['brick', 2]], lotsPerSide: [1, 2], coverage: 0.65,
    towerChance: 0.15, roundChance: 0.05, trees: 'none', treeDensity: 0.1, refinery: true, coolingTowers: true, sun: 17.2,
  },
  european: {
    id: 'european', name: 'Altstadt Varenne', tagline: 'Stone old quarter, domes, plazas, modern ring road',
    N: 14, block: 62, road: 13, hwLanes: 4, ground: '#4f5b3d', groundVar: 1, sidewalk: 0xb0a690, fogTint: 0xb4bcc4, haze: 1,
    heights: d => d < 0.6 ? [13, 26] : [16, 48],
    styles: [['stone', 5], ['brick', 2], ['whiteRender', 3]], lotsPerSide: [3, 4], coverage: 0.9,
    towerChance: 0.04, roundChance: 0.02, trees: 'deciduous', treeDensity: 0.35, domes: true, ringRoad: true, sun: 10.5,
  },
  suburb: {
    id: 'suburb', name: 'Cedar Hollow', tagline: 'Suburban sprawl, strip malls, interstate interchange',
    N: 10, block: 110, road: 18, hwLanes: 8, ground: '#55693c', groundVar: 1, sidewalk: 0xb5b2aa, fogTint: 0xb5c6d6, haze: 0.8,
    heights: d => d < 0.2 ? [12, 40] : [5, 9],
    styles: [['house', 6], ['concrete', 2], ['brick', 1]], lotsPerSide: [3, 4], coverage: 0.45,
    towerChance: 0.02, roundChance: 0, trees: 'deciduous', treeDensity: 1, houses: true, sun: 13,
  },
};
