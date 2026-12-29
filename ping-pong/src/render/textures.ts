import * as THREE from 'three';
import { TABLE_L, TABLE_W } from '../physics/constants';

/** Every texture is painted here at start-up, so the game ships no image files and has no licences to track. */

type Paint = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function canvasTexture(w: number, h: number, paint: Paint, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let seed = 11;
const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;

function speckle(g: CanvasRenderingContext2D, w: number, h: number, amount: number): void {
  const d = g.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    const n = (rnd() - 0.5) * amount;
    d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n;
  }
  g.putImageData(d, 0, 0);
}

/** Playing surface: base colour, 20 mm edge lines, 3 mm centre line. */
export function tableTexture(color: string): THREE.CanvasTexture {
  const W = 2048, H = Math.round((2048 * TABLE_W) / TABLE_L);
  return canvasTexture(W, H, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 5);
    const m = w / TABLE_L; g.fillStyle = '#f4f6f5';
    const e = 0.02 * m, c = 0.0035 * m;
    g.fillRect(0, 0, w, e); g.fillRect(0, h - e, w, e); g.fillRect(0, 0, e, h); g.fillRect(w - e, 0, e, h);
    g.fillRect(0, h / 2 - c / 2, w, c);
  });
}

/** Fine grain used for roughness and bump on painted, rubber and floor surfaces. */
export function grainTexture(size: number, low: number, high: number, blur = 0): THREE.CanvasTexture {
  const t = canvasTexture(size, size, (g, w, h) => {
    g.fillStyle = `rgb(${(low + high) / 2},${(low + high) / 2},${(low + high) / 2})`; g.fillRect(0, 0, w, h);
    speckle(g, w, h, high - low);
    if (blur) { g.filter = `blur(${blur}px)`; g.drawImage(g.canvas, 0, 0); }
    for (let i = 0; i < 40; i++) {
      const x = rnd() * w, y = rnd() * h, r = 20 + rnd() * size * 0.2, a = g.createRadialGradient(x, y, 0, x, y, r);
      a.addColorStop(0, `rgba(${rnd() > 0.5 ? 255 : 0},${128},${128},0.05)`); a.addColorStop(1, 'rgba(128,128,128,0)');
      g.fillStyle = a; g.fillRect(0, 0, w, h);
    }
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Plywood blade / flared handle grain. */
export function woodTexture(dark: boolean): THREE.CanvasTexture {
  const t = canvasTexture(256, 1024, (g, w, h) => {
    const base = dark ? ['#7a4a26', '#5a3218'] : ['#d8b27c', '#c3965c'];
    const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, base[0]); gr.addColorStop(0.5, base[1]); gr.addColorStop(1, base[0]);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * w, amp = 2 + rnd() * 9, ph = rnd() * 6, f = 0.003 + rnd() * 0.006;
      g.strokeStyle = `rgba(${dark ? '40,18,6' : '110,66,24'},${0.08 + rnd() * 0.22})`; g.lineWidth = 0.6 + rnd() * 2.2;
      g.beginPath();
      for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * f + ph) * amp, y);
      g.stroke();
    }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(50,24,8,${rnd() * 0.25})`; g.fillRect(rnd() * w, rnd() * h, 1, 6 + rnd() * 26); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** One cell of knotted netting, tiled. Alpha-tested by coverage. */
export function netTexture(): THREE.CanvasTexture {
  const t = canvasTexture(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#1b2230'; g.lineWidth = 11;
    g.strokeRect(0, 0, w, h);
    g.fillStyle = '#2a3346';
    for (const x of [0, w]) for (const y of [0, h]) { g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(150,170,200,0.35)'; g.lineWidth = 2; g.strokeRect(1, 1, w, h);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Ball print makes rotation readable: a seam and a small maker's mark. */
export function ballTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#fbf8ee'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(150,140,120,0.35)'; g.fillRect(0, h / 2 - 1, w, 2);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const x of [w * 0.25, w * 0.75]) {
      g.fillStyle = '#1d3f8f'; g.font = '700 30px Archivo Variable, sans-serif'; g.fillText('OZMERA', x, h / 2 - 26);
      g.fillStyle = '#e2571f'; g.fillRect(x - 46, h / 2 + 10, 92, 10);
    }
  });
}

/** Invented sponsors only. */
export const SPONSORS: { name: string; bg: string; ink: string; mark: 'bar' | 'dot' | 'chev' | 'ring' }[] = [
  { name: 'OZMERA', bg: '#0f3a8a', ink: '#ffffff', mark: 'chev' },
  { name: 'Trindlewick', bg: '#e9ecee', ink: '#122a52', mark: 'dot' },
  { name: 'NIGHT RALLY', bg: '#d94f1c', ink: '#ffffff', mark: 'bar' },
  { name: 'Pellwyn Air', bg: '#0b5c63', ink: '#eafcf7', mark: 'ring' },
  { name: 'VANTORRO', bg: '#14161c', ink: '#f0c23c', mark: 'chev' },
  { name: 'Quillby Tea', bg: '#1d5a34', ink: '#f6f1dc', mark: 'dot' },
];

export function boardTexture(i: number): THREE.CanvasTexture {
  const s = SPONSORS[i % SPONSORS.length];
  return canvasTexture(1024, 300, (g, w, h) => {
    g.fillStyle = s.bg; g.fillRect(0, 0, w, h);
    g.fillStyle = s.ink; g.strokeStyle = s.ink; g.lineWidth = 16;
    g.font = `800 ${s.name.length > 9 ? 124 : 150}px "Archivo Variable", sans-serif`;
    (g as CanvasRenderingContext2D & { fontStretch: string }).fontStretch = 'expanded';
    g.textBaseline = 'middle'; g.textAlign = 'center';
    const tw = Math.min(g.measureText(s.name).width, w - 220);
    const x0 = w / 2 - tw / 2 - 40;
    g.fillText(s.name, w / 2 + 48, h / 2 + 6, w - 220);
    g.beginPath();
    if (s.mark === 'dot') { g.arc(x0 - 4, h / 2, 34, 0, 7); g.fill(); }
    else if (s.mark === 'ring') { g.arc(x0 - 4, h / 2, 32, 0, 7); g.stroke(); }
    else if (s.mark === 'chev') { g.moveTo(x0 - 40, h / 2 - 44); g.lineTo(x0 + 4, h / 2); g.lineTo(x0 - 40, h / 2 + 44); g.stroke(); }
    else for (let k = 0; k < 3; k++) g.fillRect(x0 - 50 + k * 24, h / 2 - 44, 13, 88);
  });
}

export const CROWD_COLS = 8, CROWD_ROWS = 4;
/**
 * Atlas of seated spectators. They sit outside the light and outside the camera's focus, so they are
 * painted as out-of-focus shapes with a faint rim from the court, never as readable figures.
 */
export function crowdTexture(): THREE.CanvasTexture {
  const C = 128, R = 192, W = C * CROWD_COLS, H = R * CROWD_ROWS;
  const skin = ['#d9a583', '#b57d58', '#7d4f34', '#54362a', '#e0b797', '#966446'];
  const hair = ['#2a211d', '#3a2a1e', '#5a3f2a', '#26211f', '#7d623e', '#6e6c6c'];
  const cloth = ['#8b9099', '#2f3d5e', '#5e2a28', '#23252d', '#8a7647', '#38564b', '#4c415c', '#a09d95', '#1a1d24', '#3b4048'];
  return canvasTexture(W, H, (g) => {
    const src = document.createElement('canvas'); src.width = W; src.height = H; const q = src.getContext('2d')!;
    for (let r = 0; r < CROWD_ROWS; r++) for (let c = 0; c < CROWD_COLS; c++) {
      const k = r * CROWD_COLS + c;
      q.save(); q.translate(c * C, r * R); q.beginPath(); q.rect(6, 6, C - 12, R); q.clip();
      const lean = (rnd() - 0.5) * 16, cx = C / 2 + lean * 0.4, hx = cx + lean * 0.5, hy = 50 + rnd() * 14, w = 35 + rnd() * 9;
      const cl = cloth[Math.floor(rnd() * cloth.length)], sk = skin[Math.floor(rnd() * skin.length)], hr = hair[Math.floor(rnd() * hair.length)];
      const sh = hy + 34 + rnd() * 5;
      q.fillStyle = cl; q.beginPath(); q.moveTo(hx - 9, sh - 6);
      q.bezierCurveTo(cx - w * 0.8, sh, cx - w, sh + 12, cx - w - 5, sh + 50); q.lineTo(cx - w + 2, R); q.lineTo(cx + w - 2, R); q.lineTo(cx + w + 5, sh + 50);
      q.bezierCurveTo(cx + w, sh + 12, cx + w * 0.8, sh, hx + 9, sh - 6); q.fill();
      // arms in the lap, folded, or raised with a phone
      const pose = k % 6; q.strokeStyle = cl; q.lineWidth = 17; q.lineCap = 'round'; q.beginPath();
      if (pose === 1) { q.moveTo(cx - w + 4, sh + 30); q.lineTo(cx + 12, sh + 48); q.moveTo(cx + w - 4, sh + 30); q.lineTo(cx - 12, sh + 48); }
      else if (pose === 4) { q.moveTo(cx + w - 5, sh + 30); q.lineTo(cx + w - 2, sh + 4); }
      else { q.moveTo(cx - w + 4, sh + 30); q.lineTo(cx - 12, sh + 74); q.moveTo(cx + w - 4, sh + 30); q.lineTo(cx + 12, sh + 74); }
      q.stroke();
      if (pose !== 1 && pose !== 4) { q.fillStyle = sk; q.beginPath(); q.ellipse(cx, sh + 76, 12, 8, 0, 0, 7); q.fill(); }
      if (pose === 4) { q.fillStyle = sk; q.beginPath(); q.arc(cx + w - 4, sh - 6, 8, 0, 7); q.fill(); }
      q.fillStyle = sk; q.fillRect(hx - 8, hy + 10, 16, 24);
      q.beginPath(); q.ellipse(hx, hy, 16.5, 19, lean * 0.012, 0, 7); q.fill();
      q.fillStyle = hr; q.beginPath(); q.ellipse(hx - lean * 0.1, hy - 6, 18.5, 17, 0, Math.PI * 0.98, Math.PI * 0.02); q.fill();
      if (k % 4 === 1) { q.beginPath(); q.ellipse(hx - 12, hy + 3, 5, 15, 0.1, 0, 7); q.ellipse(hx + 12, hy + 3, 5, 15, -0.1, 0, 7); q.fill(); }
      q.fillStyle = 'rgba(20,10,8,0.4)'; q.fillRect(hx - 9, hy - 3, 18, 4); // brow shadow
      // light comes from the court below and in front; everything lower down falls into shadow
      q.globalCompositeOperation = 'source-atop';
      const f = q.createLinearGradient(0, hy - 24, 0, R); f.addColorStop(0, 'rgba(4,6,14,0.42)'); f.addColorStop(0.35, 'rgba(4,6,14,0.38)'); f.addColorStop(1, 'rgba(0,0,0,0.85)');
      q.fillStyle = f; q.fillRect(0, 0, C, R);
      const e = q.createLinearGradient(cx - w, 0, cx + w, 0); e.addColorStop(0, 'rgba(0,0,0,0.45)'); e.addColorStop(0.3, 'rgba(0,0,0,0.05)'); e.addColorStop(0.65, 'rgba(0,0,0,0)'); e.addColorStop(1, 'rgba(0,0,0,0.3)');
      q.fillStyle = e; q.fillRect(0, 0, C, R);
      q.restore();
    }
    g.clearRect(0, 0, W, H); g.filter = 'blur(3.6px)'; g.drawImage(src, 0, 0); g.filter = 'none';
  });
}

/** Soft dark blob for baked contact shadows. */
export function blobTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(0,0,0,0.75)'); r.addColorStop(0.45, 'rgba(0,0,0,0.5)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  });
}

export function ringTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (g, w) => {
    g.clearRect(0, 0, w, w);
    g.strokeStyle = '#fff'; g.lineWidth = 14; g.beginPath(); g.arc(w / 2, w / 2, w * 0.4, 0, 7); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fill();
  });
}

/** Light cone falloff. */
export function beamTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 256, (g, w, h) => {
    const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, 'rgba(255,255,255,0.9)'); v.addColorStop(0.35, 'rgba(255,255,255,0.28)'); v.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = v; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-in';
    const x = g.createLinearGradient(0, 0, w, 0); x.addColorStop(0, 'rgba(0,0,0,0)'); x.addColorStop(0.5, '#000'); x.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = x; g.fillRect(0, 0, w, h);
  });
}
