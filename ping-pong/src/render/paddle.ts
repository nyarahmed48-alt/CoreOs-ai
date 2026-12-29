import * as THREE from 'three';
import { PADDLE_R } from '../physics/constants';
import type { V3 } from '../physics/vec';
import { PERSONAS, type Mood, type Persona } from '../ai/personas';
import type { LevelId } from '../ai/levels';
import { FaceTexture } from './face';
import { MIRROR_LAYER } from './table';
import { grainTexture, woodTexture } from './textures';

const R = PADDLE_R;

/** Blade outline: slightly egg-shaped head running into the neck. `cut` trims the rubber above the handle. */
function outline(inset: number, cut: boolean): THREE.Shape {
  const w = R * 0.97 - inset, h = R * 1.02 - inset, s = new THREE.Shape();
  const nx = 0.0135, ny = -R - 0.012;
  if (cut) {
    const y = -R * 0.86; const x = 0.038;
    s.moveTo(-x, y); s.bezierCurveTo(-w * 0.86, -h * 0.72, -w * 1.02, -h * 0.35, -w, 0.004);
    s.bezierCurveTo(-w * 0.98, h * 0.6, -w * 0.52, h, 0, h);
    s.bezierCurveTo(w * 0.52, h, w * 0.98, h * 0.6, w, 0.004);
    s.bezierCurveTo(w * 1.02, -h * 0.35, w * 0.86, -h * 0.72, x, y);
    s.quadraticCurveTo(0, y + 0.012, -x, y);
  } else {
    s.moveTo(-nx, ny); s.bezierCurveTo(-nx - 0.004, -h * 0.93, -w * 1.04, -h * 0.72, -w, 0.004);
    s.bezierCurveTo(-w * 0.98, h * 0.6, -w * 0.52, h, 0, h);
    s.bezierCurveTo(w * 0.52, h, w * 0.98, h * 0.6, w, 0.004);
    s.bezierCurveTo(w * 1.04, -h * 0.72, nx + 0.004, -h * 0.93, nx, ny);
    s.lineTo(-nx, ny);
  }
  return s;
}

const extrude = (s: THREE.Shape, d: number, bevel: number): THREE.ExtrudeGeometry => {
  const g = new THREE.ExtrudeGeometry(s, { depth: d - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 40 });
  g.translate(0, 0, -(d / 2 - bevel)); return g;
};

let shared: { blade: THREE.BufferGeometry; rubber: THREE.BufferGeometry; sponge: THREE.BufferGeometry; handle: THREE.BufferGeometry; wood: THREE.Texture; dark: THREE.Texture; grain: THREE.Texture } | null = null;
function parts() {
  if (shared) return shared;
  const h = new THREE.CylinderGeometry(1, 1, 0.1, 28, 12);
  const p = h.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (0.05 - p.getY(i)) / 0.1; // 0 at the neck, 1 at the butt
    const flare = 0.0135 + 0.0035 * t * t * t + 0.0012 * Math.sin(t * Math.PI);
    p.setX(i, p.getX(i) * flare); p.setZ(i, p.getZ(i) * (0.0108 + 0.0022 * t * t));
  }
  h.computeVertexNormals(); h.translate(0, -R - 0.052, 0);
  const wood = woodTexture(false); wood.repeat.set(5, 5);
  const grain = grainTexture(256, 70, 190); grain.repeat.set(26, 26);
  return (shared = { blade: extrude(outline(0, false), 0.0062, 0.0008), rubber: extrude(outline(0.0022, true), 0.0018, 0.0005), sponge: extrude(outline(0.0024, true), 0.002, 0.0002), handle: h, wood, dark: woodTexture(true), grain });
}

export class PaddleView {
  readonly group = new THREE.Group();
  private face: THREE.MeshPhysicalMaterial;
  private roll = 0;
  private persona: Persona | null = null; private faceTex: FaceTexture | null = null; private hasFace = false;
  private mood: Mood = 'calm'; private moodT = 0; private clock = 0;
  private act: 'win' | 'lose' | 'hello' | null = null; private actT = 0;
  private glow = new THREE.Color(); private glowK = 0; private glowWant = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  /** `colorFront`: the coloured rubber faces the net (opponent) or the camera (player). */
  constructor(private side: 1 | -1, colorFront: boolean) {
    const s = parts();
    const wood = new THREE.MeshStandardMaterial({ map: s.wood, roughness: 0.55 });
    const mk = (c: number) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.5, bumpMap: s.grain, bumpScale: 0.25, clearcoat: 0.18, clearcoatRoughness: 0.45, envMapIntensity: 0.8 });
    this.face = mk(0x8a070c);
    const black = mk(0x0c0c0f);
    const sponge = new THREE.MeshStandardMaterial({ color: 0xe2b64a, roughness: 0.95 });
    const g = this.group;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.z = z; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    add(s.blade, wood);
    add(s.sponge, sponge, 0.0041); add(s.sponge, sponge, -0.0041);
    add(s.rubber, colorFront ? this.face : black, 0.006); add(s.rubber, colorFront ? black : this.face, -0.006);
    add(s.handle, new THREE.MeshPhysicalMaterial({ map: s.dark, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.4 }));
    // inlay stripes and butt medallion
    for (const x of [-0.006, 0.006]) for (const z of [-1, 1]) {
      const st = add(new THREE.BoxGeometry(0.0018, 0.09, 0.0008), new THREE.MeshStandardMaterial({ color: 0xe8d9b4, roughness: 0.5 }));
      st.position.set(x, -R - 0.05, z * 0.0104);
    }
    const lens = add(new THREE.CylinderGeometry(0.006, 0.006, 0.001, 20), new THREE.MeshStandardMaterial({ color: 0xd8b24a, metalness: 1, roughness: 0.3 }));
    lens.rotation.x = Math.PI / 2; lens.position.set(0, -R - 0.03, 0.0125);
    g.traverse((o) => o.layers.enable(MIRROR_LAYER));
  }

  /** Gives an opponent their own rubber: an emblem, or a living face in Arcade. */
  setPersona(id: LevelId, face: boolean): void {
    this.persona = PERSONAS[id]; this.hasFace = face; this.faceTex ??= new FaceTexture(R); this.face.map = this.faceTex.tex; this.face.needsUpdate = true; this.face.color.setScalar(0.62);
    this.mood = 'calm'; this.act = null; this.faceTex.draw(this.persona, face, 'calm', false);
  }
  feel(m: Mood, seconds = 1.6): void { this.mood = m; this.moodT = seconds; }
  /** A bit of body language: a twirl, a droop, or a bow on entry. */
  emote(a: 'win' | 'lose' | 'hello'): void { this.act = a; this.actT = 0; }
  /** Glows while a power shot is loaded. */
  charge(color: number | null): void { this.glowWant = color === null ? 0 : 1; if (color !== null) this.glow.set(color); }

  setColor(hex: string): void { this.face.color.set(hex).multiplyScalar(0.55); }

  /** Pose from physics: position and face normal. The wrist roll follows an arm coming from the body. */
  pose(p: V3, n: V3, dt: number): void {
    const want = Math.max(-1.15, Math.min(1.15, (p.x * this.side + 0.02) * 1.5)) * -this.side;
    this.roll += (want - this.roll) * (1 - Math.exp(-dt * 9));
    const g = this.group;
    g.position.set(p.x, p.y, p.z);
    const z = new THREE.Vector3(n.x, n.y, n.z).normalize();
    const y = new THREE.Vector3(Math.sin(-this.roll), Math.cos(this.roll), 0);
    const x = new THREE.Vector3().crossVectors(y, z).normalize(); y.crossVectors(z, x);
    this.m.makeBasis(x, y, z); this.q.setFromRotationMatrix(this.m); g.quaternion.copy(this.q);
    this.clock += dt;
    if (this.act) {
      const len = this.act === 'hello' ? 1.1 : 0.85, t = (this.actT += dt) / len; if (t >= 1) this.act = null;
      else if (this.act === 'lose') { const k = Math.sin(t * Math.PI); g.rotateX(this.side * 0.7 * k); g.position.y -= 0.07 * k; }
      else { const e = t * t * (3 - 2 * t); g.rotateY(e * Math.PI * (this.act === 'hello' ? 4 : 2)); g.position.y += Math.sin(t * Math.PI) * 0.12; }
    }
    if (this.moodT > 0 && (this.moodT -= dt) <= 0) this.mood = 'calm';
    if (this.persona) this.faceTex!.draw(this.persona, this.hasFace, this.mood, this.clock % 3.4 < 0.12);
    this.glowK += (this.glowWant - this.glowK) * (1 - Math.exp(-dt * 6));
    this.face.emissive.copy(this.glow); this.face.emissiveIntensity = this.glowK * (0.16 + 0.1 * Math.sin(this.clock * 9));
  }
}
