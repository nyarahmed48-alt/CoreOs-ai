import * as THREE from 'three';
import type { Emblem, Mood, Persona } from '../ai/personas';

const S = 256;

/** Paints an opponent's rubber: their emblem, or in Arcade a face that reacts to the match. */
export class FaceTexture {
  readonly tex: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D;
  private key = '';
  constructor(radius: number) {
    const c = document.createElement('canvas'); c.width = c.height = S; this.g = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    // The rubber's texture coordinates are metres from the paddle centre.
    this.tex.repeat.set(1 / (2.1 * radius), 1 / (2.1 * radius)); this.tex.offset.set(0.5, 0.5);
  }
  draw(p: Persona, face: boolean, mood: Mood, blink: boolean): void {
    const key = `${p.color}${face}${mood}${blink}`; if (key === this.key) return; this.key = key;
    const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = p.color; g.fillRect(0, 0, S, S); g.lineCap = g.lineJoin = 'round';
    if (face) this.face(p, mood, blink); else { g.fillStyle = g.strokeStyle = p.ink; this.emblem(p.emblem); }
    this.tex.needsUpdate = true;
  }
  private emblem(e: Emblem): void {
    const g = this.g; g.translate(S / 2, S / 2); g.lineWidth = 15; g.beginPath();
    if (e === 'bolt') { for (const [x, y] of [[18, -78], [-46, 12], [-6, 12], [-20, 78], [48, -18], [8, -18]]) g.lineTo(x, y); g.closePath(); g.fill(); }
    else if (e === 'star') { for (let i = 0; i < 10; i++) { const r = i % 2 ? 31 : 76, a = (i * Math.PI) / 5 - Math.PI / 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); }
    else if (e === 'swirl') { for (let i = 0; i < 90; i++) { const a = i * 0.16, r = 6 + i * 0.78; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); }
    else { g.moveTo(0, -72); g.quadraticCurveTo(30, -52, 60, -52); g.quadraticCurveTo(62, 30, 0, 74); g.quadraticCurveTo(-62, 30, -60, -52); g.quadraticCurveTo(-30, -52, 0, -72); g.stroke(); }
  }
  private face(p: Persona, m: Mood, blink: boolean): void {
    const g = this.g, dark = '#10121a';
    for (const s of [-1, 1]) {
      const x = S / 2 + s * 46, y = 104, h = m === 'shock' ? 40 : m === 'happy' ? 32 : 34;
      if (blink) { g.strokeStyle = dark; g.lineWidth = 11; g.beginPath(); g.moveTo(x - 28, y); g.lineTo(x + 28, y); g.stroke(); }
      else {
        g.fillStyle = '#fff'; g.beginPath(); g.ellipse(x, y, 31, h, 0, 0, 7); g.fill();
        g.fillStyle = dark; g.beginPath(); g.arc(x - s * 5, y + (m === 'sad' ? 12 : 5), m === 'shock' ? 9 : 16, 0, 7); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(x - s * 5 + 6, y + (m === 'sad' ? 6 : -1), 5, 0, 7); g.fill();
      }
      const t = m === 'angry' ? 17 : m === 'sad' ? -15 : 0, up = m === 'shock' ? -20 : m === 'happy' ? -9 : m === 'angry' ? 9 : 0;
      g.strokeStyle = p.ink === '#1a0b02' ? dark : p.ink; g.lineWidth = 14; g.beginPath(); g.moveTo(x - s * 30, y - 42 + up + t); g.lineTo(x + s * 30, y - 42 + up - t); g.stroke();
    }
    g.strokeStyle = g.fillStyle = dark; g.lineWidth = 11; g.beginPath(); const y = 178;
    if (m === 'happy') { g.arc(S / 2, y - 14, 34, 0, Math.PI); g.closePath(); g.fill(); }
    else if (m === 'shock') { g.ellipse(S / 2, y, 14, 20, 0, 0, 7); g.fill(); }
    else if (m === 'sad') { g.arc(S / 2, y + 24, 28, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
    else if (m === 'angry') { g.rect(S / 2 - 32, y - 10, 64, 20); g.fill(); g.fillStyle = '#fff'; for (let i = 0; i < 4; i++) g.fillRect(S / 2 - 28 + i * 15, y - 5, 11, 10); }
    else { g.moveTo(S / 2 - 24, y); g.quadraticCurveTo(S / 2 + 4, y + 14, S / 2 + 26, y - 6); g.stroke(); }
  }
}
