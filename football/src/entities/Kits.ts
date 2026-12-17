import * as THREE from 'three';

export type KitPattern = 'plain' | 'stripes' | 'hoops' | 'sash' | 'halves' | 'pinstripe';

export interface KitColors {
  shirt: string;
  secondary: string;
  shorts: string;
  socks: string;
  number: string;
  pattern: KitPattern;
}

function paintPattern(g: CanvasRenderingContext2D, kit: KitColors, w: number, h: number): void {
  g.fillStyle = kit.shirt;
  g.fillRect(0, 0, w, h);
  g.fillStyle = kit.secondary;
  switch (kit.pattern) {
    case 'stripes':
      for (let x = 0; x < w; x += w / 5) g.fillRect(x + w / 20, 0, w / 10, h);
      break;
    case 'pinstripe':
      for (let x = 0; x < w; x += w / 12) g.fillRect(x, 0, 3, h);
      break;
    case 'hoops':
      for (let y = 0; y < h; y += h / 4) g.fillRect(0, y + h / 16, w, h / 8);
      break;
    case 'sash':
      g.save();
      g.translate(w / 2, h / 2);
      g.rotate(-0.75);
      g.fillRect(-w, -h / 9, w * 2, h / 4.5);
      g.restore();
      break;
    case 'halves':
      g.fillRect(w / 2, 0, w / 2, h);
      break;
    case 'plain':
    default:
      g.fillRect(0, 0, w, h * 0.07);
      break;
  }
  // fabric shading
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0.18)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.05)');
  grad.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
}

function numberStyle(g: CanvasRenderingContext2D, kit: KitColors, size: number): void {
  g.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = kit.number;
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.lineWidth = size * 0.05;
}

const texCache = new Map<string, { front: THREE.CanvasTexture; back: THREE.CanvasTexture }>();

/** Front (crest + small number) and back (name + big number) shirt textures. */
export function shirtTextures(kit: KitColors, number: number, name: string, crest: string): { front: THREE.CanvasTexture; back: THREE.CanvasTexture } {
  const key = `${kit.shirt}${kit.secondary}${kit.pattern}${kit.number}|${number}|${name}|${crest}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const S = 256;
  const mk = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    return [c, c.getContext('2d')!];
  };
  const [fc, fg] = mk();
  paintPattern(fg, kit, S, S);
  // crest
  fg.fillStyle = kit.number;
  fg.beginPath();
  fg.moveTo(170, 50); fg.lineTo(205, 50); fg.lineTo(205, 78); fg.quadraticCurveTo(187, 98, 187, 98); fg.quadraticCurveTo(170, 82, 170, 78);
  fg.closePath();
  fg.fill();
  fg.fillStyle = kit.shirt;
  fg.font = '900 16px Arial';
  fg.textAlign = 'center';
  fg.fillText(crest.slice(0, 1), 187, 76);
  numberStyle(fg, kit, 64);
  fg.strokeText(String(number), 92, 150);
  fg.fillText(String(number), 92, 150);

  const [bc, bg] = mk();
  paintPattern(bg, kit, S, S);
  bg.fillStyle = kit.number;
  bg.font = '800 26px Arial';
  bg.textAlign = 'center';
  bg.fillText(name.toUpperCase().slice(0, 12), S / 2, 52);
  numberStyle(bg, kit, 140);
  bg.strokeText(String(number), S / 2, 150);
  bg.fillText(String(number), S / 2, 150);

  const toTex = (c: HTMLCanvasElement): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const res = { front: toTex(fc), back: toTex(bc) };
  texCache.set(key, res);
  return res;
}

/** Choose the kit that contrasts best with the opponent's. */
export function kitDistance(a: string, b: string): number {
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  return Math.hypot(ca.r - cb.r, ca.g - cb.g, ca.b - cb.b);
}
