import * as THREE from 'three';
import { PITCH } from '../config/constants';
import { Crowd, type Seat } from './Crowd';
import type { MowPattern } from './Pitch';
import type { TimeOfDay, WeatherId } from './Environment';

export type StadiumId = 'cauldron' | 'glass' | 'derby' | 'training';

export interface StadiumInfo {
  id: StadiumId;
  name: string;
  description: string;
  time: TimeOfDay;
  weather: WeatherId;
  mow: MowPattern;
}

export const STADIUMS: StadiumInfo[] = [
  { id: 'cauldron', name: 'Grand European Cauldron', description: 'Steep three-tier bowl, packed crowd, LED boards, towering floodlights.', time: 'night', weather: 'clear', mow: 'stripes' },
  { id: 'glass', name: 'Modern Glass Arena', description: 'Sweeping cantilevered glass roof, golden daylight and sunsets.', time: 'sunset', weather: 'clear', mow: 'checker' },
  { id: 'derby', name: 'Rainy Night Derby', description: 'Old ground under pylons: volumetric beams, rain, mist and a slick pitch.', time: 'night', weather: 'rain', mow: 'stripes' },
  { id: 'training', name: 'Pro Training Complex', description: 'Open-air sunlit pitches with mannequins, target rings and rebound boards.', time: 'day', weather: 'clear', mow: 'diagonal' },
];

export const stadiumInfo = (id: StadiumId): StadiumInfo => STADIUMS.find((s) => s.id === id) ?? STADIUMS[0]!;

const SPONSORS = ['VOLTA ENERGY', 'NOVA AIR', 'PITCHCRAFT', 'KINETIC BOOTS', 'AURUM BANK', 'ZENITH TELECOM', 'HYDRA WATER', 'ORBIT MOTORS', 'LUMEN TV', 'SUMMIT COFFEE'];
const SPONSOR_COLORS = ['#ff3b5c', '#22d3ee', '#facc15', '#a3e635', '#f97316', '#c084fc', '#38bdf8', '#f43f5e'];

const sgnPow = (v: number, p: number): number => Math.sign(v) * Math.abs(v) ** p;

interface TierSpec {
  offset: number;
  depth: number;
  baseH: number;
  rise: number;
  rowDepth: number;
  n: number;
  color: number;
  filter?: (t: number) => boolean;
}

export interface FloodlightSpot {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

/**
 * Procedural stadium generator. Stands are superellipse "ring tiers" so one
 * builder produces a rectangular cauldron, an oval glass bowl or partial
 * terraces for the derby ground.
 */
export class Stadium {
  readonly group = new THREE.Group();
  readonly crowds: Crowd[] = [];
  readonly floodlights: FloodlightSpot[] = [];
  readonly lampMaterials: THREE.MeshBasicMaterial[] = [];
  readonly beamMaterials: THREE.ShaderMaterial[] = [];
  readonly trainingProps = new THREE.Group();
  private ledTexture: THREE.CanvasTexture | null = null;
  private ledCanvas: HTMLCanvasElement | null = null;
  private ledTimer = 0;
  private ledSet = 0;
  crowdLevel = 1;

  constructor(readonly info: StadiumInfo, palette: string[], private readonly night: boolean) {
    switch (info.id) {
      case 'cauldron': this.buildCauldron(palette); break;
      case 'glass': this.buildGlass(palette); break;
      case 'derby': this.buildDerby(palette); break;
      case 'training': this.buildTraining(); break;
    }
    if (info.id !== 'training') this.buildLedBoards();
    this.buildDugouts();
  }

  // ---------- builders ----------

  private ringTier(spec: TierSpec, seats: Seat[]): void {
    const segs = 220;
    const a0 = PITCH.halfL + spec.offset, b0 = PITCH.halfW + spec.offset;
    const p = 2 / spec.n;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const base = new THREE.Color(spec.color);
    const accent = base.clone().offsetHSL(0, 0, -0.08);
    const topH = spec.baseH + spec.depth * spec.rise;
    const ring = (t: number, off: number): [number, number] => {
      const a = a0 + off, b = b0 + off;
      return [a * sgnPow(Math.cos(t), p), b * sgnPow(Math.sin(t), p)];
    };
    // vertex rows: 0 front-bottom(ground) 1 front-top 2 back-top 3 back-top+wall 4 back ground
    const rows: [number, number][] = [[0, 0], [0, spec.baseH], [spec.depth, topH], [spec.depth, topH + 1.6], [spec.depth + 0.4, 0]];
    let vi = 0;
    const valid: boolean[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      valid.push(!spec.filter || spec.filter(t));
      const shade = Math.floor(i / 6) % 2 === 0 ? base : accent;
      for (const [off, h] of rows) {
        const [x, z] = ring(t, off);
        pos.push(x, h, z);
        col.push(shade.r, shade.g, shade.b);
      }
    }
    const R = rows.length;
    for (let i = 0; i < segs; i++) {
      if (!valid[i] || !valid[i + 1]) continue;
      for (let r = 0; r < R - 1; r++) {
        const a = i * R + r, b = (i + 1) * R + r;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    vi = pos.length / 3;
    void vi;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.group.add(mesh);

    // seats along rows, uniform arc length
    const rowsN = Math.floor(spec.depth / spec.rowDepth);
    for (let j = 0; j < rowsN; j++) {
      const off = (j + 0.5) * spec.rowDepth;
      const h = spec.baseH + off * spec.rise;
      // sample perimeter
      const samples = 900;
      let acc = 0;
      let prev = ring(0, off);
      const spacing = 0.72;
      for (let i = 1; i <= samples; i++) {
        const t = (i / samples) * Math.PI * 2;
        const cur = ring(t, off);
        acc += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
        prev = cur;
        if (acc >= spacing) {
          acc = 0;
          if (spec.filter && !spec.filter(t)) continue;
          // skip seats directly behind the narrow aisle stairs
          if (i % 60 < 2) continue;
          const yaw = Math.atan2(-cur[0], -cur[1]);
          seats.push({ pos: new THREE.Vector3(cur[0], h, cur[1]), yaw });
        }
      }
    }
  }

  private addCrowd(seats: Seat[], palette: string[], fill: number): void {
    if (seats.length === 0) return;
    const crowd = new Crowd(seats, palette, fill);
    this.crowds.push(crowd);
    this.group.add(crowd.mesh);
  }

  private buildCauldron(palette: string[]): void {
    const seats: Seat[] = [];
    const n = 7;
    this.ringTier({ offset: 8, depth: 14, baseH: 1.2, rise: 0.55, rowDepth: 0.85, n, color: 0x2a2f3a }, seats);
    this.ringTier({ offset: 23, depth: 13, baseH: 11, rise: 0.68, rowDepth: 0.85, n, color: 0x232733 }, seats);
    this.ringTier({ offset: 37, depth: 12, baseH: 22, rise: 0.8, rowDepth: 0.85, n, color: 0x1d212b }, seats);
    this.addCrowd(seats, palette, 0.96);
    // partial roof over top tier
    this.roofRing(49, 52, 34, 0x14161c, 0.95, false);
    // four corner floodlight towers
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const base = new THREE.Vector3(sx * (PITCH.halfL + 48), 0, sz * (PITCH.halfW + 46));
      this.tower(base, 56, sx, sz);
    }
  }

  private buildGlass(palette: string[]): void {
    const seats: Seat[] = [];
    this.ringTier({ offset: 9, depth: 16, baseH: 1.0, rise: 0.5, rowDepth: 0.9, n: 2.6, color: 0xd9dee7 }, seats);
    this.ringTier({ offset: 27, depth: 14, baseH: 12, rise: 0.62, rowDepth: 0.9, n: 2.6, color: 0xc7ced9 }, seats);
    this.addCrowd(seats, palette, 0.9);
    // cantilevered glass roof
    this.roofRing(26, 44, 30, 0x9fd4ff, 0.32, true);
    // steel trusses
    const steel = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.8, roughness: 0.35 });
    const a0 = PITCH.halfL + 26, b0 = PITCH.halfW + 26;
    for (let i = 0; i < 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      const p = 2 / 2.6;
      const xi = a0 * sgnPow(Math.cos(t), p), zi = b0 * sgnPow(Math.sin(t), p);
      const xo = (a0 + 18) * sgnPow(Math.cos(t), p), zo = (b0 + 18) * sgnPow(Math.sin(t), p);
      const a = new THREE.Vector3(xi, 31, zi), b = new THREE.Vector3(xo, 36, zo);
      const len = a.distanceTo(b);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, len), steel);
      beam.position.copy(a).add(b).multiplyScalar(0.5);
      beam.lookAt(b);
      this.group.add(beam);
    }
    // roof-edge light strips
    const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(this.night ? 6 : 1.2), toneMapped: false });
    this.lampMaterials.push(strip);
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * Math.PI * 2;
      const p = 2 / 2.6;
      const x = a0 * sgnPow(Math.cos(t), p), z = b0 * sgnPow(Math.sin(t), p);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(5, 0.4, 0.8), strip);
      lamp.position.set(x, 30.6, z);
      lamp.lookAt(0, 0, 0);
      this.group.add(lamp);
      if (i % 3 === 0) this.floodlights.push({ pos: lamp.position.clone(), target: new THREE.Vector3(x * 0.25, 0, z * 0.25) });
    }
  }

  private buildDerby(palette: string[]): void {
    const seats: Seat[] = [];
    // long-side covered stands + one terrace end, open far end
    const sides = (t: number): boolean => Math.abs(Math.sin(t)) > 0.5 || Math.cos(t) < -0.85;
    this.ringTier({ offset: 7, depth: 15, baseH: 0.9, rise: 0.42, rowDepth: 0.8, n: 12, color: 0x3a2f2a, filter: sides }, seats);
    this.addCrowd(seats, palette, 0.97);
    // corrugated roofs over the side stands
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide });
    for (const sz of [-1, 1]) {
      const roof = new THREE.Mesh(new THREE.PlaneGeometry(PITCH.length + 20, 18), roofMat);
      roof.rotation.x = -Math.PI / 2 + sz * 0.12;
      roof.position.set(0, 13.5, sz * (PITCH.halfW + 15));
      roof.castShadow = true;
      this.group.add(roof);
      for (let i = -5; i <= 5; i++) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 13.5, 8), roofMat);
        col.position.set(i * 11, 6.75, sz * (PITCH.halfW + 22.5));
        this.group.add(col);
      }
    }
    // far end: scoreboard + houses silhouette
    const sb = new THREE.Mesh(new THREE.BoxGeometry(18, 7, 1), new THREE.MeshStandardMaterial({ color: 0x111111 }));
    sb.position.set(PITCH.halfL + 20, 8, 0);
    sb.rotation.y = Math.PI / 2;
    this.group.add(sb);
    const houseMat = new THREE.MeshStandardMaterial({ color: 0x1d1a1a, roughness: 1 });
    for (let i = 0; i < 14; i++) {
      const h = 6 + Math.random() * 8;
      const house = new THREE.Mesh(new THREE.BoxGeometry(7, h, 9), houseMat);
      house.position.set(PITCH.halfL + 38 + Math.random() * 8, h / 2, -45 + i * 7);
      this.group.add(house);
    }
    // six pylons along the touchlines
    for (const sz of [-1, 1]) for (const sx of [-1, 0, 1]) {
      this.tower(new THREE.Vector3(sx * 42, 0, sz * (PITCH.halfW + 26)), 34, sx === 0 ? 0.0001 : sx, sz);
    }
  }

  private buildTraining(): void {
    // fences, trees, adjacent pitches, small bleacher, props
    const fence = new THREE.MeshStandardMaterial({ color: 0x2f3b2f, roughness: 0.8, metalness: 0.3, transparent: true, opacity: 0.55 });
    for (const sz of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(PITCH.length + 30, 4), fence);
      f.position.set(0, 2, sz * (PITCH.halfW + 10));
      this.group.add(f);
    }
    for (const sx of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(PITCH.width + 20, 6), fence);
      f.rotation.y = Math.PI / 2;
      f.position.set(sx * (PITCH.halfL + 14), 3, 0);
      this.group.add(f);
    }
    // adjacent pitches
    const grassB = new THREE.MeshStandardMaterial({ color: 0x4d8a3c, roughness: 0.95 });
    const lineM = new THREE.MeshBasicMaterial({ color: 0xe8ece4 });
    for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(90, 55).rotateX(-Math.PI / 2), grassB);
      p.position.set(0, 0.005, sz * (PITCH.halfW + 45));
      p.receiveShadow = true;
      this.group.add(p);
      const outline = new THREE.Mesh(new THREE.RingGeometry(8.9, 9.1, 48).rotateX(-Math.PI / 2), lineM);
      outline.position.set(0, 0.01, sz * (PITCH.halfW + 45));
      this.group.add(outline);
    }
    // trees
    const trunk = new THREE.MeshStandardMaterial({ color: 0x5b3a22 });
    const leaf = new THREE.MeshStandardMaterial({ color: 0x2f6b2a, roughness: 0.9 });
    const coneGeo = new THREE.ConeGeometry(3.5, 9, 10);
    const trunkGeo = new THREE.CylinderGeometry(0.35, 0.45, 3, 8);
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2;
      const r = 120 + Math.random() * 40;
      const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.8;
      const t = new THREE.Mesh(trunkGeo, trunk);
      t.position.set(x, 1.5, z);
      const c = new THREE.Mesh(coneGeo, leaf);
      c.position.set(x, 7, z);
      c.scale.setScalar(0.8 + Math.random() * 0.6);
      c.castShadow = true;
      this.group.add(t, c);
    }
    // small bleacher
    const seats: Seat[] = [];
    const bleach = new THREE.Mesh(new THREE.BoxGeometry(30, 3, 6), new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.6 }));
    bleach.position.set(0, 1.5, PITCH.halfW + 14);
    this.group.add(bleach);
    for (let i = 0; i < 60; i++) seats.push({ pos: new THREE.Vector3(-14 + Math.random() * 28, 3, PITCH.halfW + 12 + Math.random() * 4), yaw: Math.PI });
    this.addCrowd(seats, ['#1d4ed8', '#e5e7eb', '#111827'], 0.35);
    this.crowdLevel = 0.12;
    // light poles (unlit by day)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 22, 10), new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.6 }));
      pole.position.set(sx * (PITCH.halfL + 8), 11, sz * (PITCH.halfW + 8));
      this.group.add(pole);
    }
    this.buildTrainingProps();
    this.group.add(this.trainingProps);
  }

  private buildTrainingProps(): void {
    // practice mannequins (wall dummies) beside the box
    const dummyMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.5 });
    for (let i = 0; i < 4; i++) {
      const d = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.3, 4, 10), dummyMat);
      d.position.set(-20, 0.9, -28 + i * 0.6);
      d.castShadow = true;
      this.trainingProps.add(d);
    }
    // rebound boards
    const boardMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.2 });
    for (const z of [-25, 25]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(4, 0.6, 0.15), boardMat);
      b.position.set(-30, 0.3, z);
      b.rotation.y = 0.3 * Math.sign(z);
      b.castShadow = true;
      this.trainingProps.add(b);
    }
    // cone stack
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.5 });
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.32, 12), coneMat);
      c.position.set(-35 + i * 0.5, 0.16, 30);
      this.trainingProps.add(c);
    }
  }

  /** Roof ring between offsets (inner→outer) at height h. */
  private roofRing(inner: number, outer: number, h: number, color: number, opacity: number, glass: boolean): void {
    const segs = 160;
    const n = this.info.id === 'glass' ? 2.6 : 7;
    const p = 2 / n;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      for (const [off, y] of [[inner, h], [outer, h + 4]] as [number, number][]) {
        pos.push((PITCH.halfL + off) * sgnPow(Math.cos(t), p), y, (PITCH.halfW + off) * sgnPow(Math.sin(t), p));
      }
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2, b = (i + 1) * 2;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = glass
      ? new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, metalness: 0.2, transparent: true, opacity, side: THREE.DoubleSide, clearcoat: 1, envMapIntensity: 1.6 })
      : new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.4, side: THREE.DoubleSide, transparent: opacity < 1, opacity });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !glass;
    this.group.add(mesh);
  }

  /** Floodlight tower with a bright lamp bank aimed at the pitch. */
  private tower(base: THREE.Vector3, height: number, sx: number, sz: number): void {
    const steel = new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.7, roughness: 0.4 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.1, height, 10), steel);
    pole.position.copy(base).setY(height / 2);
    pole.castShadow = true;
    this.group.add(pole);
    const head = new THREE.Group();
    head.position.copy(base).setY(height + 2);
    head.lookAt(new THREE.Vector3(0, -30, 0));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(12, 7, 0.8), steel);
    head.add(frame);
    // lamp face (texture of bulbs)
    const c = document.createElement('canvas');
    c.width = 192; c.height = 112;
    const g = c.getContext('2d')!;
    g.fillStyle = '#222';
    g.fillRect(0, 0, 192, 112);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 7; x++) {
      const grd = g.createRadialGradient(14 + x * 27, 14 + y * 27, 1, 14 + x * 27, 14 + y * 27, 12);
      grd.addColorStop(0, '#ffffff');
      grd.addColorStop(0.6, '#f4f8ff');
      grd.addColorStop(1, '#444');
      g.fillStyle = grd;
      g.beginPath(); g.arc(14 + x * 27, 14 + y * 27, 12, 0, Math.PI * 2); g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const lampMat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1, 1, 1).multiplyScalar(this.night ? 7 : 1.1), toneMapped: false });
    this.lampMaterials.push(lampMat);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 6.5), lampMat);
    face.position.z = 0.45;
    head.add(face);
    this.group.add(head);
    const target = new THREE.Vector3(-sx * 18, 0, -sz * 10);
    this.floodlights.push({ pos: head.position.clone(), target });
  }

  private buildLedBoards(): void {
    const c = document.createElement('canvas');
    c.width = 2048; c.height = 64;
    this.ledCanvas = c;
    this.drawLed(0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    this.ledTexture = tex;
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1, 1, 1).multiplyScalar(this.night ? 2.2 : 1.3), toneMapped: false });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
    const dx = PITCH.halfL + 4.6, dz = PITCH.halfW + 3.8;
    const sides: [number, number, number, number][] = [
      [0, -dz, 0, PITCH.length + 6], [0, dz, Math.PI, PITCH.length + 6], [-dx, 0, Math.PI / 2, PITCH.width + 4], [dx, 0, -Math.PI / 2, PITCH.width + 4],
    ];
    for (const [x, z, ry, len] of sides) {
      const segments = Math.ceil(len / 12);
      for (let i = 0; i < segments; i++) {
        const w = len / segments;
        const off = -len / 2 + w * (i + 0.5);
        // leave a gap behind each goal
        if ((ry === Math.PI / 2 || ry === -Math.PI / 2) && Math.abs(off) < 6) continue;
        const geo = new THREE.PlaneGeometry(w - 0.1, 0.9);
        const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
        for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) + i) * (w / 40));
        const board = new THREE.Mesh(geo, mat);
        board.position.set(x + Math.cos(ry) * off, 0.5, z - Math.sin(ry) * off);
        board.rotation.y = ry;
        this.group.add(board);
        const back = new THREE.Mesh(new THREE.BoxGeometry(w, 1.0, 0.25), backMat);
        back.position.copy(board.position).add(new THREE.Vector3(-Math.sin(ry) * -0.14, 0, -Math.cos(ry) * 0.14));
        back.rotation.y = ry;
        back.position.y = 0.5;
        this.group.add(back);
      }
    }
  }

  private drawLed(set: number): void {
    const c = this.ledCanvas;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.fillStyle = '#05060a';
    g.fillRect(0, 0, c.width, c.height);
    const n = 4;
    for (let i = 0; i < n; i++) {
      const name = SPONSORS[(i + set * 3) % SPONSORS.length]!;
      const col = SPONSOR_COLORS[(i + set * 2) % SPONSOR_COLORS.length]!;
      const x0 = (i * c.width) / n;
      const grd = g.createLinearGradient(x0, 0, x0 + c.width / n, 0);
      grd.addColorStop(0, col);
      grd.addColorStop(1, '#0b0d14');
      g.fillStyle = grd;
      g.fillRect(x0 + 4, 4, c.width / n - 8, c.height - 8);
      g.fillStyle = '#ffffff';
      g.font = '900 38px Arial';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(name, x0 + c.width / n / 2, c.height / 2 + 2);
    }
    // LED pixel grid
    g.fillStyle = 'rgba(0,0,0,0.28)';
    for (let x = 0; x < c.width; x += 4) g.fillRect(x, 0, 1, c.height);
    for (let y = 0; y < c.height; y += 4) g.fillRect(0, y, c.width, 1);
  }

  private buildDugouts(): void {
    if (this.info.id === 'training') return;
    const mat = new THREE.MeshPhysicalMaterial({ color: 0x9db4c8, transparent: true, opacity: 0.4, roughness: 0.1 });
    const frame = new THREE.MeshStandardMaterial({ color: 0x1f2937 });
    for (const sx of [-1, 1]) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(9, 0.5, 2.2), frame);
      base.position.y = 0.25;
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 9, 16, 1, true, 0, Math.PI), mat);
      roof.rotation.z = Math.PI / 2;
      roof.rotation.x = Math.PI / 2;
      roof.position.y = 0.6;
      g.add(base, roof);
      g.position.set(sx * 9, 0, PITCH.halfW + 5.6);
      this.group.add(g);
    }
  }

  /** Per-frame animation: crowd, LED scroll and rotation of sponsor sets. */
  update(dt: number, excitement: number): void {
    for (const c of this.crowds) c.update(dt, excitement);
    if (this.ledTexture) {
      this.ledTexture.offset.x -= dt * 0.08;
      this.ledTimer += dt;
      if (this.ledTimer > 9) {
        this.ledTimer = 0;
        this.ledSet++;
        this.drawLed(this.ledSet);
        this.ledTexture.needsUpdate = true;
      }
    }
  }

  celebrate(amount: number): void {
    for (const c of this.crowds) c.setExcitement(amount);
    if (this.ledCanvas && this.ledTexture && amount > 0.9) {
      const g = this.ledCanvas.getContext('2d')!;
      g.fillStyle = '#ffd400';
      g.fillRect(0, 0, this.ledCanvas.width, this.ledCanvas.height);
      g.fillStyle = '#000';
      g.font = '900 44px Arial';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let i = 0; i < 4; i++) g.fillText('G O A L !', (i + 0.5) * (this.ledCanvas.width / 4), 34);
      this.ledTexture.needsUpdate = true;
      this.ledTimer = 3;
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
    this.ledTexture?.dispose();
  }
}
