import * as THREE from 'three';
import { BARRIER_H, COURT_HALF_L, COURT_HALF_W } from '../physics/constants';
import { MIRROR_LAYER } from './table';
import { CROWD_COLS, CROWD_ROWS, beamTexture, boardTexture, canvasTexture, crowdTexture, grainTexture, SPONSORS } from './textures';

const LAMPS: [number, number][] = [-2.6, 0, 2.6].flatMap((x) => [-4.5, -1.5, 1.5, 4.5].map((z) => [x, z] as [number, number]));
export const LAMP_Y = 6.6;

export type Theme = 'arcade' | 'send' | null;
const NEON = {
  arcade: { floor: '#160c33', outer: '#ff2f92', inner: '#2fd6ff', arrows: '255,190,60' },
  send: { floor: '#12100e', outer: '#ff4a12', inner: '#ffd23f', arrows: '255,74,18' },
};

export class Arena {
  readonly group = new THREE.Group();
  readonly key: THREE.SpotLight;
  private crowd!: THREE.InstancedMesh;
  private crowdU = { uTime: { value: 0 }, uHype: { value: 0 } };
  private flashes!: THREE.Points;
  private beams = new THREE.Group();
  private hype = 0;
  private rows = 10;
  private boards: THREE.MeshBasicMaterial[] = [];
  private screenGroup = new THREE.Group();
  private screen: { tex: THREE.CanvasTexture; g: CanvasRenderingContext2D };
  private perRow: number[] = [];
  private court!: THREE.MeshStandardMaterial; private ribbon = new THREE.MeshBasicMaterial({ color: 0x12327c }); private beamMat!: THREE.MeshBasicMaterial;
  private lights: { l: THREE.Light; base: number; keep: number }[] = [];
  private dimWant = 0; private dim = 0; private arcade = false; private spots: THREE.SpotLight[] = []; private spotK = 0;

  constructor() {
    const g = this.group;
    this.floor();
    this.barriers();
    this.stands();
    this.truss();

    this.key = new THREE.SpotLight(0xfff2e0, 118, 20, 0.62, 0.55, 2);
    this.key.position.set(0.9, LAMP_Y, 0.5); this.key.target.position.set(0, 0.7, 0);
    this.key.castShadow = true; this.key.shadow.bias = -0.00015; this.key.shadow.normalBias = 0.004;
    this.key.shadow.camera.near = 3; this.key.shadow.camera.far = 8.5; this.key.shadow.radius = 2.2;
    const fill = new THREE.SpotLight(0xdfeaff, 58, 24, 0.85, 0.9, 2);
    fill.position.set(-3, 6.4, 4); fill.target.position.set(0, 0.7, -0.5);
    const back = new THREE.SpotLight(0xdfeaff, 44, 24, 0.85, 0.9, 2);
    back.position.set(1.5, 6.4, -6); back.target.position.set(0, 0.7, 0);
    g.add(this.key, this.key.target, fill, fill.target, back, back.target, new THREE.HemisphereLight(0x8ea4c8, 0x331a16, 0.35));

    // `keep`: how much of each lamp stays on at match point. The table itself always stays bright.
    this.lights = [{ l: this.key, base: this.key.intensity, keep: 0.95 }, { l: fill, base: fill.intensity, keep: 0.35 }, { l: back, base: back.intensity, keep: 0.45 }];
    // Coloured show lights that sweep the floor in Arcade and on big moments.
    for (const [c, x] of [[0xff3d9a, -4], [0x3d8bff, 4]] as const) { const s = new THREE.SpotLight(c, 0, 16, 0.32, 0.7, 1.4); s.position.set(x, 6.2, -5); s.target.position.set(x * 0.6, 0, -2); g.add(s, s.target); this.spots.push(s); }

    // Big screen above the far stand, visible in menus and replays.
    const c = document.createElement('canvas'); c.width = 1024; c.height = 384;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.screen = { tex, g: c.getContext('2d')! };
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.4), new THREE.MeshBasicMaterial({ map: tex, color: 0xb8b8b8 }));
    scr.position.set(0, 6.1, -13.6); scr.rotation.x = 0.12; this.screenGroup.add(scr); g.add(this.screenGroup);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(6.7, 2.7, 0.3), new THREE.MeshStandardMaterial({ color: 0x0a0c12, roughness: 0.6 }));
    frame.position.set(0, 6.1, -13.8); frame.rotation.x = 0.12; this.screenGroup.add(frame);
    this.setScreen('NIGHT RALLY', '');
  }

  private courtMap!: THREE.Texture; private neon: Partial<Record<'arcade' | 'send', THREE.Texture>> = {};
  private theme: Theme = null;
  /** The show modes swap the sports floor for a dark one with neon lines, and turn the show lights on. */
  setTheme(t: Theme): void {
    if (this.theme === t) return; this.theme = t; const on = !!t, n = t && NEON[t]; this.arcade = on;
    if (t && n && !this.neon[t]) this.neon[t] = canvasTexture(1024, 2048, (g, w, h) => {
      g.fillStyle = n.floor; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 5000; i++) { g.fillStyle = 'rgba(170,150,255,0.03)'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      g.strokeStyle = n.outer; g.lineWidth = 9; g.strokeRect(70, 120, w - 140, h - 240); g.strokeStyle = n.inner; g.lineWidth = 6; g.strokeRect(110, 165, w - 220, h - 330);
      for (let i = 0; i < 7; i++) { g.strokeStyle = `rgba(${n.arrows},${0.75 - i * 0.1})`; g.lineWidth = 12; g.beginPath(); g.moveTo(w / 2 - 170, 330 + i * 62); g.lineTo(w / 2, 250 + i * 62); g.lineTo(w / 2 + 170, 330 + i * 62); g.stroke(); g.beginPath(); g.moveTo(w / 2 - 170, h - 330 - i * 62); g.lineTo(w / 2, h - 250 - i * 62); g.lineTo(w / 2 + 170, h - 330 - i * 62); g.stroke(); }
    });
    const map = (t && this.neon[t]) ?? null; this.court.map = map ?? this.courtMap; this.court.emissiveMap = map; this.court.emissive.set(on ? 0x8a8a8a : 0x000000); this.court.needsUpdate = true;
    this.ribbon.color.set(n ? n.outer : 0x12327c); this.beamMat.color.set(on ? 0x4a2a70 : 0x2a3040);
  }
  /** 0 = normal light, 1 = the hall goes dark around the table. */
  mood(dark: number): void { this.dimWant = dark; }

  private floor(): void {
    const grain = grainTexture(512, 100, 170); grain.repeat.set(14, 14);
    const map = canvasTexture(1024, 1024, (g, w, h) => {
      g.fillStyle = '#541310'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,190,170' : '30,0,0'},0.035)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      // roll seams of the sports floor
      g.fillStyle = 'rgba(40,6,6,0.35)'; for (let x = 0; x < w; x += w / 5) g.fillRect(x, 0, 1.6, h);
    });
    map.anisotropy = 8;
    this.courtMap = map;
    const court = new THREE.Mesh(new THREE.PlaneGeometry(COURT_HALF_W * 2, COURT_HALF_L * 2), this.court = new THREE.MeshStandardMaterial({ map, roughness: 0.66, roughnessMap: grain, bumpMap: grain, bumpScale: 0.2, envMapIntensity: 0.75 }));
    court.rotation.x = -Math.PI / 2; court.receiveShadow = true;
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x0b0d14, roughness: 0.7 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.01;
    this.group.add(court, outer);
  }

  private barriers(): void {
    const tex = SPONSORS.map((_, i) => boardTexture(i));
    const back = new THREE.MeshStandardMaterial({ color: 0x0c0f16, roughness: 0.7 });
    const W = 2.33;
    const panel = (x: number, z: number, ry: number, i: number) => {
      const m = new THREE.MeshBasicMaterial({ map: tex[i % tex.length], color: 0x868686 }); this.boards.push(m);
      const p = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, BARRIER_H, 0.05), back);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.07, BARRIER_H - 0.05), m); face.position.z = 0.0265;
      p.add(box, face); p.position.set(x, BARRIER_H / 2, z); p.rotation.y = ry;
      p.traverse((o) => o.layers.enable(MIRROR_LAYER)); this.group.add(p);
    };
    for (let i = -1; i <= 1; i++) { panel(i * W, -COURT_HALF_L, 0, i + 2 + (i === 0 ? 0 : 3)); panel(i * W, COURT_HALF_L, Math.PI, i + 4); }
    for (let i = 0; i < 5; i++) { const z = (i - 2) * W; panel(-COURT_HALF_W, z, Math.PI / 2, i); panel(COURT_HALF_W, z, -Math.PI / 2, i + 3); }
  }

  private stands(): void {
    const mat = new THREE.MeshStandardMaterial({ color: 0x090c14, roughness: 0.9 });
    const seat = new THREE.MeshStandardMaterial({ color: 0x0b1226, roughness: 0.75 });
    const N = 10, rise = 0.4, depth = 0.82;
    const pts: { x: number; y: number; z: number; ry: number; row: number }[] = [];
    const block = (len: number, ry: number, d0: number, off: number) => {
      const g = new THREE.Group(); g.rotation.y = ry;
      for (let r = 0; r < N; r++) {
        const y = 0.55 + r * rise, z = -(d0 + r * depth);
        const st = new THREE.Mesh(new THREE.BoxGeometry(len, y, depth), mat); st.position.set(off, y / 2, z); g.add(st);
        const se = new THREE.Mesh(new THREE.BoxGeometry(len, 0.42, 0.06), seat); se.position.set(off, y + 0.4, z - 0.24); g.add(se);
        const n = Math.floor(len / 0.56);
        for (let i = 0; i < n; i++) {
          if (Math.abs(i / n - 0.5) < 0.014 * 1.5 || Math.random() < 0.09) continue; // aisle and empty seats
          const v = new THREE.Vector3(off - len / 2 + (i + 0.5) * 0.56 + (Math.random() - 0.5) * 0.1, y + 0.5, z - 0.05).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
          pts.push({ x: v.x, y: v.y, z: v.z, ry, row: r });
        }
      }
      // glowing ribbon board along the front
      const rb = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.1), this.ribbon);
      rb.position.set(off, 0.5, -(d0 - depth / 2 - 0.01)); g.add(rb);
      this.group.add(g);
    };
    block(20, 0, 8.2, 0); block(17, Math.PI / 2, 5.8, 0); block(17, -Math.PI / 2, 5.8, 0); block(16, Math.PI, 8.6, 0);

    pts.sort((a, b) => a.row - b.row);
    this.perRow = Array.from({ length: N + 1 }, (_, r) => pts.filter((p) => p.row < r).length);
    const geo = new THREE.PlaneGeometry(0.62, 0.93);
    const cell = new Float32Array(pts.length), phase = new Float32Array(pts.length);
    const m = new THREE.MeshBasicMaterial({ map: crowdTexture(), alphaTest: 0.5 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.crowdU);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute float aCell; attribute float aPhase; uniform float uTime; uniform float uHype;`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
        vMapUv = (uv + vec2(mod(aCell, ${CROWD_COLS}.0), floor(aCell / ${CROWD_COLS}.0))) / vec2(${CROWD_COLS}.0, ${CROWD_ROWS}.0);`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        float hop = step(1.0 - uHype, fract(aPhase * 7.31));
        transformed.y += hop * abs(sin(uTime * (6.0 + aPhase * 3.0) + aPhase * 40.0)) * 0.16 * uHype + sin(uTime * 0.9 + aPhase * 50.0) * 0.008;
        transformed.x += sin(uTime * 0.6 + aPhase * 80.0) * 0.012;`);
    };
    this.crowd = new THREE.InstancedMesh(geo, m, pts.length);
    const o = new THREE.Object3D(), col = new THREE.Color();
    pts.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z); o.rotation.y = p.ry; const s = 0.94 + Math.random() * 0.14; o.scale.set(Math.random() < 0.5 ? -s : s, s, s); o.updateMatrix();
      this.crowd.setMatrixAt(i, o.matrix);
      const l = (0.17 + Math.random() * 0.11) * Math.exp(-p.row * 0.17); // light falls away up the stand
      this.crowd.setColorAt(i, col.setRGB(l * 1.02, l * 0.98, l * 1.12));
      cell[i] = Math.floor(Math.random() * CROWD_COLS * CROWD_ROWS); phase[i] = Math.random();
    });
    m.side = THREE.DoubleSide;
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 1)); geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    this.crowd.frustumCulled = false; this.group.add(this.crowd);

    // Phone and camera flashes in the dark.
    const n = 70, fp = new Float32Array(n * 3), fa = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = pts[Math.floor(Math.random() * pts.length)]; fp.set([p.x, p.y + 0.12, p.z + (p.ry === 0 ? 0.12 : 0)], i * 3); fa[i] = Math.random(); }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3)); fg.setAttribute('aPhase', new THREE.BufferAttribute(fa, 1));
    this.flashes = new THREE.Points(fg, new THREE.ShaderMaterial({
      uniforms: this.crowdU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float aPhase; uniform float uTime; uniform float uHype; varying float vA;
        void main(){ float t = fract(uTime * (0.05 + uHype * 0.25) + aPhase * 9.0); vA = step(0.985, t) * 1.6 + (aPhase > 0.82 ? 0.22 : 0.0);
        vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = (vA > 1.0 ? 90.0 : 34.0) / -mv.z; }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.85,0.92,1.0) * vA * smoothstep(0.5,0.0,d), 1.0); }`,
    }));
    this.group.add(this.flashes);
  }

  private truss(): void {
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1d25, roughness: 0.5, metalness: 0.7 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.6, 7.8) });
    for (const x of [-2.6, 0, 2.6]) for (const dy of [0, 0.35]) for (const dx of [-0.16, 0.16]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 13, 8), dark); b.rotation.x = Math.PI / 2; b.position.set(x + dx, LAMP_Y + 0.35 + dy, 0); this.group.add(b);
    }
    const beam = this.beamMat = new THREE.MeshBasicMaterial({ map: beamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, color: 0x2a3040, opacity: 0.55 });
    for (const [x, z] of LAMPS) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.42), dark); h.position.set(x, LAMP_Y + 0.1, z);
      const l = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.34), glow); l.rotation.x = Math.PI / 2; l.position.set(x, LAMP_Y + 0.015, z); l.layers.enable(MIRROR_LAYER);
      this.group.add(h, l);
      for (const r of [0, Math.PI / 2]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(2, 3.4), beam); p.position.set(x, LAMP_Y - 1.7, z); p.rotation.y = r + 0.4; this.beams.add(p); }
    }
    this.group.add(this.beams);
  }

  /** Lamps and dark surroundings only; rendered once into the HDR environment map that lights every material. */
  static lightRig(): THREE.Scene {
    const s = new THREE.Scene();
    const room = new THREE.Mesh(new THREE.BoxGeometry(18, 9, 22), new THREE.MeshBasicMaterial({ color: 0x0a0e18, side: THREE.BackSide })); room.position.y = 3.6; s.add(room);
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(38, 36, 32) });
    for (const [x, z] of LAMPS) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.55), lamp); l.rotation.x = Math.PI / 2; l.position.set(x, 5.8, z); s.add(l); }
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(7, 12), new THREE.MeshBasicMaterial({ color: 0x4a1714 })); fl.rotation.x = -Math.PI / 2; fl.position.y = -0.85; s.add(fl);
    const bd = (c: number, x: number, z: number, ry: number, w: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.7), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, -0.4, z); m.rotation.y = ry; s.add(m); };
    bd(0x3f66b0, 0, -6, 0, 7); bd(0x8a8f98, -3.5, 0, Math.PI / 2, 12); bd(0xa04a22, 3.5, 0, -Math.PI / 2, 12);
    return s;
  }

  setQuality(rows: number, beams: boolean, shadow: number): void {
    this.rows = rows; this.crowd.count = this.perRow[Math.min(rows, this.perRow.length - 1)]; this.beams.visible = beams; for (const s of this.spots) s.visible = beams;
    if (this.key.shadow.mapSize.x !== shadow) { this.key.shadow.mapSize.set(shadow, shadow); this.key.shadow.map?.dispose(); this.key.shadow.map = null; }
  }
  get crowdRows(): number { return this.rows; }

  /** On tall phones the big screen would sit right behind the score graphics. */
  showScreen(on: boolean): void { this.screenGroup.visible = on; }

  cheer(level: number): void { this.hype = Math.min(1, Math.max(this.hype, level)); }

  setScreen(a: string, b: string): void {
    const { g, tex } = this.screen, w = 1024, h = 384;
    g.fillStyle = '#0a1c44'; g.fillRect(0, 0, w, h); g.fillStyle = '#d94f1c'; g.fillRect(0, h - 26, w, 26);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${b ? 190 : 130}px "Archivo Variable", sans-serif`; g.fillText(a, w / 2, b ? 150 : 180, w - 80);
    if (b) { g.font = '600 62px "Archivo Variable", sans-serif'; g.fillText(b, w / 2, 292, w - 80); }
    tex.needsUpdate = true;
  }

  update(dt: number): void {
    this.crowdU.uTime.value += dt; const t = this.crowdU.uTime.value;
    this.dim += (this.dimWant - this.dim) * Math.min(1, dt * 2.2);
    for (const { l, base, keep } of this.lights) l.intensity = base * (this.arcade ? 0.9 : 1) * (1 + (keep - 1) * this.dim);
    (this.crowd.material as THREE.MeshBasicMaterial).color.setScalar(1 - 0.6 * this.dim); for (const b of this.boards) b.color.setScalar(0.24 * (1 - 0.55 * this.dim));
    this.spotK += ((this.arcade ? 0.55 + this.hype * 0.6 : this.hype > 0.75 ? 0.7 : 0) - this.spotK) * Math.min(1, dt * 3);
    this.spots.forEach((s, i) => { s.intensity = 60 * this.spotK; const a = t * 0.7 + i * Math.PI; s.target.position.set(Math.sin(a) * 2.6, 0, -2.4 + Math.cos(a * 0.8) * 2); });
    this.hype = Math.max(0, this.hype - dt * 0.28);
    this.crowdU.uHype.value += (this.hype - this.crowdU.uHype.value) * Math.min(1, dt * 5);
  }
}
