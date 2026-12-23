// Shared PBR material library. Everything in the game draws from this one set.
import * as THREE from 'three';
import { makeTextures } from './textures.js';

export let MAT = null;
export let TEX = null;

export function makeMaterials() {
  const T = (TEX = makeTextures());
  // tile = metres covered by one repeat of the texture (used by box-projected UVs)
  const std = (o, tile = 0.5) => {
    const { ns, ...rest } = o;
    const m = new THREE.MeshStandardMaterial(rest);
    if (ns !== undefined) m.normalScale.set(ns, ns);
    m.userData.tile = tile;
    return m;
  };
  const paint = (color, roughness = 0.5) =>
    std({ color, roughness, metalness: 0, normalMap: T.paintNormal, ns: 0.25, roughnessMap: T.paintRough }, 0.35);

  MAT = {
    // Metals
    steel: std({ color: 0xc3c7c9, metalness: 1, roughness: 0.46, roughnessMap: T.brushRough, normalMap: T.brushNormal, ns: 0.35 }, 0.3),
    machined: std({ color: 0xd6d9da, metalness: 1, roughness: 0.27, roughnessMap: T.brushRough, normalMap: T.brushNormal, ns: 0.16 }, 0.12),
    ground: std({ color: 0xdfe2e3, metalness: 1, roughness: 0.52, roughnessMap: T.brushRough, normalMap: T.brushNormal, ns: 0.12 }, 0.12),
    honed: std({ color: 0xc9cdcf, metalness: 1, roughness: 0.30, normalMap: T.honeNormal, ns: 0.5 }, 0),
    chrome: std({ color: 0xe6e9ea, metalness: 1, roughness: 0.10 }),
    blackOxide: std({ color: 0x34373a, metalness: 0.85, roughness: 0.44, normalMap: T.castNormal, ns: 0.12 }, 0.1),
    castIron: std({ color: 0x84878a, metalness: 0.72, roughness: 0.74, map: T.castMap, roughnessMap: T.castRough, normalMap: T.castNormal, ns: 0.75 }, 0.14),
    castAlu: std({ color: 0xc6cacb, metalness: 0.92, roughness: 0.62, map: T.castMap, roughnessMap: T.castRough, normalMap: T.castNormal, ns: 0.5 }, 0.12),
    galv: std({ color: 0xb4babc, metalness: 0.9, roughness: 0.62, roughnessMap: T.brushRough }, 1.1),
    copper: std({ color: 0xd98a5f, metalness: 1, roughness: 0.28, roughnessMap: T.brushRough }, 0.1),
    brass: std({ color: 0xd3ab5a, metalness: 1, roughness: 0.26, roughnessMap: T.brushRough }, 0.1),
    // Non-metals
    rubber: std({ color: 0x1d1e1f, roughness: 0.86, normalMap: T.castNormal, ns: 0.25 }, 0.1),
    mat: std({ color: 0x26292a, roughness: 0.82, normalMap: T.studNormal, ns: 0.9 }, 0.06),
    plastic: std({ color: 0x232628, roughness: 0.52, normalMap: T.castNormal, ns: 0.12 }, 0.06),
    plasticRed: std({ color: 0xa8281f, roughness: 0.38 }),
    plasticAmber: std({ color: 0xe0a01c, roughness: 0.42 }),
    plasticBlue: std({ color: 0x24499c, roughness: 0.42 }),
    plasticGrey: std({ color: 0xa9b0b1, roughness: 0.5 }),
    foam: std({ color: 0x2b2d2f, roughness: 0.96, normalMap: T.castNormal, ns: 0.4 }, 0.05),
    wood: std({ color: 0xffffff, roughness: 0.78, map: T.woodMap, roughnessMap: T.woodRough, normalMap: T.woodNormal, ns: 0.35 }, 0.75),
    ash: std({ color: 0xe0c094, roughness: 0.55, map: T.woodMap }, 0.3),
    // Paints
    green: paint(0x5f7d69, 0.46),      // machine-tool reseda
    greenDark: paint(0x3b5145, 0.5),
    graphite: paint(0x33393d, 0.42),
    white: paint(0xe4e7e6, 0.5),
    yellow: paint(0xe2a713, 0.42),
    red: paint(0xa62a20, 0.36),
    // Room
    floor: std({ color: 0xffffff, roughness: 1, map: T.floorMap, roughnessMap: T.floorRough, normalMap: T.floorNormal, ns: 0.22 }, 4.2),
    wall: std({ color: 0xe9ebe7, roughness: 0.72, map: T.blockMap, normalMap: T.blockNormal, ns: 0.7 }, 0.9),
    dado: std({ color: 0x7d9384, roughness: 0.42, map: T.blockMap, normalMap: T.blockNormal, ns: 0.6 }, 0.9),
    ceiling: std({ color: 0xc3c8c6, roughness: 0.8 }),
    peg: std({ color: 0x4a565b, metalness: 0.25, roughness: 0.5, map: T.pegMap, normalMap: T.pegNormal, ns: 0.6 }, 0.025),
    linePaint: std({ color: 0xe0a81e, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    joint: std({ color: 0x4b4c49, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    contact: new THREE.MeshBasicMaterial({ color: 0x000000, map: null, alphaMap: null, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }),
    container: std({ color: 0x5c8096, roughness: 0.62, metalness: 0.1, map: T.castMap }, 2.2),
    glass: std({ color: 0xbfd0cf, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.22, depthWrite: false }),
    // Emitters: intensity is driven by the light switches
    tube: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 7 }),
    benchTube: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1da, emissiveIntensity: 7 }),
    daylight: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xcfe0ee, emissiveIntensity: 1.6 }),
    led: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x39d06a, emissiveIntensity: 2.2 }),
  };
  MAT.contact.map = T.contact;
  for (const [k, m] of Object.entries(MAT)) m.name = k;
  return MAT;
}

export function setAnisotropy(a) {
  for (const t of Object.values(TEX)) { if (t.anisotropy !== a) { t.anisotropy = a; t.needsUpdate = true; } }
}
