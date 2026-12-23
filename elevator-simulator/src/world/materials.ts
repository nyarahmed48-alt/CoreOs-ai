import * as THREE from 'three';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
export function canvasTexture(w: number, h: number, draw: Draw, repeat = true, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
let seed = 1234;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const noise = (g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number, size = 2) => {
  for (let i = 0; i < n; i++) { const v = rnd() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${rnd() * a})`; const s = 1 + rnd() * size; g.fillRect(rnd() * w, rnd() * h, s, s); }
};
const blot = (g: CanvasRenderingContext2D, w: number, h: number, n: number, rgb: string, a: number, r: number) => {
  for (let i = 0; i < n; i++) { const x = rnd() * w, y = rnd() * h, q = r * (0.4 + rnd()); const d = g.createRadialGradient(x, y, 0, x, y, q); d.addColorStop(0, `rgba(${rgb},${a * rnd()})`); d.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = d; g.fillRect(x - q, y - q, 2 * q, 2 * q); }
};

const brushed = canvasTexture(256, 256, (g, w, h) => { g.fillStyle = '#c9cbcc'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1500; i++) { const v = 170 + rnd() * 85; g.fillStyle = `rgba(${v},${v},${v},0.16)`; g.fillRect(rnd() * w - 40, rnd() * h, 60 + rnd() * 200, 1); } });
const brushedRough = canvasTexture(256, 256, (g, w, h) => { g.fillStyle = '#8c8c8c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1500; i++) { const v = 90 + rnd() * 110; g.fillStyle = `rgba(${v},${v},${v},0.25)`; g.fillRect(rnd() * w - 40, rnd() * h, 60 + rnd() * 200, 1); } }, true, false);
const concrete = canvasTexture(512, 512, (g, w, h) => { g.fillStyle = '#8d8c88'; g.fillRect(0, 0, w, h); blot(g, w, h, 60, '40,40,40', 0.13, 90); blot(g, w, h, 50, '225,220,210', 0.12, 80); noise(g, w, h, 9000, 0.1); g.strokeStyle = 'rgba(40,40,40,.25)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h); for (const [x, y] of [[64, 64], [448, 64], [64, 448], [448, 448]]) { g.fillStyle = 'rgba(50,50,50,.45)'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); } });
const paint = canvasTexture(256, 256, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); blot(g, w, h, 22, '70,60,45', 0.12, 50); noise(g, w, h, 1500, 0.05); g.strokeStyle = 'rgba(60,55,50,.25)'; for (let i = 0; i < 14; i++) { g.beginPath(); const x = rnd() * w, y = rnd() * h; g.moveTo(x, y); g.lineTo(x + rnd() * 24 - 12, y + rnd() * 10); g.stroke(); } });
const epoxy = canvasTexture(512, 512, (g, w, h) => { g.fillStyle = '#5b6062'; g.fillRect(0, 0, w, h); blot(g, w, h, 30, '20,18,15', 0.25, 60); blot(g, w, h, 26, '170,175,175', 0.12, 90); noise(g, w, h, 5000, 0.08); });
const tile = canvasTexture(256, 256, (g, w, h) => { g.fillStyle = '#b9b3a8'; g.fillRect(0, 0, w, h); blot(g, w, h, 30, '90,80,70', 0.14, 40); noise(g, w, h, 2500, 0.08); g.strokeStyle = '#8a857c'; g.lineWidth = 3; g.strokeRect(0, 0, w, h); });
const carpet = canvasTexture(256, 256, (g, w, h) => { g.fillStyle = '#4a5257'; g.fillRect(0, 0, w, h); noise(g, w, h, 16000, 0.16, 1); });
const wood = canvasTexture(256, 256, (g, w, h) => { g.fillStyle = '#8f6a45'; g.fillRect(0, 0, w, h); for (let i = 0; i < 220; i++) { g.strokeStyle = `rgba(${50 + rnd() * 40},${30 + rnd() * 25},15,${rnd() * 0.22})`; g.beginPath(); const y = rnd() * h; g.moveTo(0, y); g.bezierCurveTo(80, y + rnd() * 10 - 5, 160, y + rnd() * 10 - 5, w, y); g.stroke(); } });
const rubber = canvasTexture(128, 128, (g, w, h) => { g.fillStyle = '#2a2c2d'; g.fillRect(0, 0, w, h); g.fillStyle = '#34373a'; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.beginPath(); g.arc(16 + x * 32, 16 + y * 32, 9, 0, 7); g.fill(); } });
const hazard = canvasTexture(128, 128, (g, w, h) => { g.fillStyle = '#e8b90c'; g.fillRect(0, 0, w, h); g.fillStyle = '#17181a'; for (let i = -2; i < 4; i++) { g.beginPath(); g.moveTo(i * 64, h); g.lineTo(i * 64 + 32, h); g.lineTo(i * 64 + 160, 0); g.lineTo(i * 64 + 128, 0); g.fill(); } });
const chequer = canvasTexture(128, 128, (g, w, h) => { g.fillStyle = '#84878a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#b4b7ba'; g.lineWidth = 5; g.lineCap = 'round'; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const a = (x + y) % 2 ? 1 : -1; const cx = 16 + x * 32, cy = 16 + y * 32; g.beginPath(); g.moveTo(cx - 8, cy - 8 * a); g.lineTo(cx + 8, cy + 8 * a); g.stroke(); } });
const mesh = canvasTexture(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#c8b030'; g.lineWidth = 6; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke(); });

/** One lay length of twisted strands. v runs along the rope. */
export const makeRopeTexture = () => canvasTexture(64, 128, (g, w, h) => {
  g.fillStyle = '#4c4a45'; g.fillRect(0, 0, w, h);
  for (let i = -6; i < 8; i++) {
    const x = i * 21.33;
    const gr = g.createLinearGradient(x, 0, x + 21, 8); gr.addColorStop(0, '#2a2825'); gr.addColorStop(0.45, '#b5b1a6'); gr.addColorStop(1, '#2f2d29');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 19, 0); g.lineTo(x + 19 + 64, h); g.lineTo(x + 64, h); g.fill();
    g.strokeStyle = 'rgba(30,28,24,.5)'; for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + k * 5 + 10, 0); g.lineTo(x + k * 5 + 60, h); g.stroke(); }
  }
});
export const chainTexture = canvasTexture(32, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#a9a9a6'; g.lineWidth = 6; g.beginPath(); g.ellipse(16, 24, 9, 18, 0, 0, 7); g.stroke(); g.fillStyle = '#8c8c88'; g.fillRect(12, 40, 8, 24); g.fillRect(12, 0, 8, 10); });

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
export const M = {
  steel: std({ map: brushed, roughnessMap: brushedRough, metalness: 0.9, roughness: 0.62, color: 0xc4c8cb }),
  steelDark: std({ map: brushed, metalness: 0.85, roughness: 0.5, color: 0x6d7276 }),
  chrome: std({ metalness: 1, roughness: 0.16, color: 0xdfe3e6 }),
  castIron: std({ map: paint, metalness: 0.55, roughness: 0.62, color: 0x4a4e51 }),
  machined: std({ metalness: 0.95, roughness: 0.28, color: 0xb9bdc0 }),
  grease: std({ metalness: 0.3, roughness: 0.25, color: 0x2a2114 }),
  galv: std({ map: concrete, metalness: 0.75, roughness: 0.55, color: 0xb8bec2 }),
  copper: std({ metalness: 0.95, roughness: 0.3, color: 0xc4713a }),
  brass: std({ metalness: 0.95, roughness: 0.3, color: 0xc9a14a }),
  concrete: std({ map: concrete, roughness: 0.93, color: 0xb9b8b4 }),
  shaftWall: std({ map: concrete, roughness: 0.95, color: 0x8b8a86, side: THREE.DoubleSide }),
  epoxy: std({ map: epoxy, roughness: 0.42, metalness: 0.05 }),
  plaster: std({ map: paint, roughness: 0.9, color: 0xd9d6cf }),
  plasterDark: std({ map: paint, roughness: 0.9, color: 0x5f666a }),
  ceiling: std({ map: paint, roughness: 0.95, color: 0xcfcfca }),
  tile: std({ map: tile, roughness: 0.32, metalness: 0.05 }),
  carpet: std({ map: carpet, roughness: 1 }),
  wood: std({ map: wood, roughness: 0.55 }),
  woodDark: std({ map: wood, roughness: 0.5, color: 0x6b5a4c }),
  rubber: std({ map: rubber, roughness: 0.85 }),
  black: std({ roughness: 0.6, color: 0x17191b }),
  graphite: std({ map: paint, roughness: 0.55, metalness: 0.25, color: 0x33383c }),
  cabinet: std({ map: paint, roughness: 0.5, metalness: 0.2, color: 0xaab0b2 }),
  yellow: std({ map: paint, roughness: 0.5, metalness: 0.15, color: 0xf0b90f }),
  green: std({ map: paint, roughness: 0.5, metalness: 0.2, color: 0x2f6e4a }),
  blue: std({ map: paint, roughness: 0.5, metalness: 0.2, color: 0x2d5a78 }),
  red: std({ roughness: 0.45, color: 0xc3271f }),
  white: std({ roughness: 0.5, color: 0xe9e9e6 }),
  hazard: std({ map: hazard, roughness: 0.6 }),
  chequer: std({ map: chequer, metalness: 0.7, roughness: 0.5 }),
  guard: std({ map: mesh, transparent: false, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.3, roughness: 0.6 }),
  fabric: std({ map: carpet, roughness: 1, color: 0x9fb0a8 }),
  fabricWarm: std({ map: carpet, roughness: 1, color: 0xd49a68 }),
  leaf: std({ roughness: 0.8, color: 0x3c6b38, side: THREE.DoubleSide }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xa9c4cc, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
  chain: std({ map: chainTexture, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.7, roughness: 0.45 }),
  /** Ceiling panels and luminaires. Brightness follows the bus voltage. */
  lamp: std({ color: 0xffffff, emissive: 0xfff1da, emissiveIntensity: 1 }),
  lampShaft: std({ color: 0xffffff, emissive: 0xffe2b0, emissiveIntensity: 1 }),
  lampEmergency: std({ color: 0x9fd8b0, emissive: 0x45ff7a, emissiveIntensity: 0 }),
};
export const lampMat = (color: number, on = 1) => std({ color: 0x222222, emissive: color, emissiveIntensity: on, roughness: 0.4 });

/** A text plate. Returns a mesh facing +z. */
const plateCache = new Map<string, THREE.Material>();
export function plate(text: string, w: number, h: number, o: { bg?: string; fg?: string; glow?: boolean; px?: number } = {}): THREE.Mesh {
  const key = [text, w, h, o.bg, o.fg, o.glow].join('|');
  let m = plateCache.get(key);
  if (!m) {
    const px = o.px ?? 512, H = Math.max(32, Math.round((px * h) / w));
    const t = canvasTexture(px, H, (g) => {
      g.fillStyle = o.bg ?? '#1d2124'; g.fillRect(0, 0, px, H);
      const lines = text.split('\n'); let fs = (H / lines.length) * 0.66;
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = o.fg ?? '#e9ecec';
      do { g.font = `600 ${fs}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`; fs *= 0.94; } while (Math.max(...lines.map((l) => g.measureText(l).width)) > px * 0.9);
      lines.forEach((l, i) => g.fillText(l, px / 2, (H * (i + 0.53)) / lines.length));
    }, false);
    m = o.glow ? new THREE.MeshBasicMaterial({ map: t }) : std({ map: t, roughness: 0.5 });
    plateCache.set(key, m);
  }
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

/** A small screen redrawn from live data. */
export class Screen {
  mesh: THREE.Mesh; tex: THREE.CanvasTexture; g: CanvasRenderingContext2D; private last = '';
  constructor(w: number, h: number, public px = 256) {
    const H = Math.round((px * h) / w); const c = document.createElement('canvas'); c.width = px; c.height = H; this.g = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: true }));
  }
  /** Lines of [text, colour]. Redraws only when the content changes. */
  text(lines: [string, string?][], on = true, big = false) {
    const key = on + JSON.stringify(lines); if (key === this.last) return; this.last = key;
    const { g, px } = this, H = g.canvas.height; g.fillStyle = on ? '#0c1214' : '#050607'; g.fillRect(0, 0, px, H);
    if (on) lines.forEach(([t, c], i) => {
      const lh = H / lines.length; g.fillStyle = c ?? '#d8dedc'; g.textAlign = big ? 'center' : 'left'; g.textBaseline = 'middle';
      let fs = lh * (big ? 0.86 : 0.7); g.font = `600 ${fs}px ui-monospace, Menlo, Consolas, monospace`;
      const m = g.measureText(t).width; if (m > px * 0.92) { fs *= (px * 0.92) / m; g.font = `600 ${fs}px ui-monospace, Menlo, Consolas, monospace`; }
      g.fillText(t, big ? px / 2 : px * 0.04, lh * (i + 0.54));
    });
    this.tex.needsUpdate = true;
  }
}
