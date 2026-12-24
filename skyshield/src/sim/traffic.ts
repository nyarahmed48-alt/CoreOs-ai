import * as THREE from 'three';
import { std } from '../core/materials';
import type { Game } from '../core/game';
import { carGeometry, carGlassGeometry } from '../models/models';
import { MAT } from '../models/kit';
import type { REdge } from './roads';
import { rand, clamp } from '../core/rng';

type CarType = 'sedan' | 'suv' | 'bus' | 'truck';
const TYPES: CarType[] = ['sedan', 'suv', 'bus', 'truck'];
const LEN: Record<CarType, number> = { sedan: 4.6, suv: 4.9, bus: 12, truck: 9 };
interface Car { type: number; slot: number; edge: number; dir: 1 | -1; t: number; lane: number; v: number; vmax: number; wait: number; state: 'drive' | 'stopped' | 'dead'; hazard: boolean; stuckT: number; uturnT: number; x: number; z: number; yaw: number }

/** Civilian traffic: lane following, signals, blackout 4-way stops, closures, rerouting, gridlock. */
export class Traffic {
  cars: Car[] = []; bodies: THREE.InstancedMesh[] = []; glass: THREE.InstancedMesh[] = []; lights: THREE.InstancedMesh;
  stats = { destroyed: 0, rerouted: 0 }; jammed = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private c = new THREE.Color(); private up = new THREE.Vector3(0, 1, 0);
  constructor(private game: Game) {
    const N = game.profile.cars; const counts = [Math.ceil(N * 0.6), Math.ceil(N * 0.27), Math.ceil(N * 0.06), Math.ceil(N * 0.07)];
    const paint = std({ color: 0xffffff, metalness: 0.6, roughness: 0.32 });
    TYPES.forEach((t, i) => {
      const b = new THREE.InstancedMesh(carGeometry(t), paint, counts[i]); const gl = new THREE.InstancedMesh(carGlassGeometry(t), MAT.glass, counts[i]);
      b.castShadow = true; b.receiveShadow = true; b.frustumCulled = gl.frustumCulled = false; this.bodies.push(b); this.glass.push(gl); game.scene.add(b, gl);
      for (let k = 0; k < counts[i]; k++) { const pal = t === 'bus' ? [0xd9a400, 0xe8e8e8, 0x2a62b0] : t === 'truck' ? [0xe8e8e8, 0x8a1c1c, 0x2d5a2d] : [0x111111, 0xe8e8e8, 0x8d9296, 0x1c2a4a, 0x7a1414, 0x2f3236, 0xc0c4c8, 0x3c4a3a];
        b.setColorAt(k, this.c.setHex(pal[Math.floor(Math.random() * pal.length)])); this.cars.push({ type: i, slot: k, edge: 0, dir: 1, t: 0, lane: 0, v: 0, vmax: 12, wait: 0, state: 'drive', hazard: false, stuckT: 0, uturnT: 0, x: 0, z: 0, yaw: 0 }); }
    });
    const lg = new THREE.BoxGeometry(1.7, 0.18, 0.1);
    this.lights = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: 0xffffff }), this.cars.length * 2); this.lights.frustumCulled = false; game.scene.add(this.lights);
  }

  init() {
    const R = this.game.roads; const cityEdges = R.edges.filter(e => !R.nodes[e.a].offmap && !R.nodes[e.b].offmap && !e.service);
    for (const car of this.cars) { const e = cityEdges[Math.floor(Math.random() * cityEdges.length)]; this.place(car, e, Math.random() < 0.5 ? 1 : -1, rand(0, e.len)); }
  }
  private lanesPerDir(e: REdge) { return Math.max(1, Math.floor(e.lanes / 2)); }
  private place(car: Car, e: REdge, dir: 1 | -1, t: number) {
    car.edge = e.id; car.dir = dir; car.t = t; car.lane = Math.floor(Math.random() * this.lanesPerDir(e)); car.state = 'drive'; car.hazard = false; car.wait = 0; car.stuckT = 0;
    car.vmax = e.speed * rand(0.85, 1.1) * (TYPES[car.type] === 'bus' || TYPES[car.type] === 'truck' ? 0.8 : 1); car.v = car.vmax * 0.6;
  }

  update(dt: number) {
    const g = this.game; const R = g.roads; const reroute = g.settings.rerouting; const power = g.infra.districtPower;
    // bucket by (edge, dir, lane) for car-following
    const buckets = new Map<number, Car[]>();
    for (const car of this.cars) { if (car.state === 'dead') continue; const k = (car.edge * 2 + (car.dir > 0 ? 1 : 0)) * 4 + car.lane; let l = buckets.get(k); if (!l) { l = []; buckets.set(k, l); } l.push(car); }
    // wrecks block their lane as well
    for (const car of this.cars) if (car.state === 'dead') { for (let ln = 0; ln < 4; ln++) { const k = (car.edge * 2 + (car.dir > 0 ? 1 : 0)) * 4 + ln; const l = buckets.get(k); if (l && ln === car.lane) l.push(car); } }
    for (const l of buckets.values()) l.sort((a, b) => a.t - b.t);
    let jam = 0;
    for (const l of buckets.values()) for (let idx = 0; idx < l.length; idx++) {
      const car = l[idx]; if (car.state === 'dead') continue;
      const e = R.edges[car.edge]; const L = LEN[TYPES[car.type]];
      const endNode = R.nodes[car.dir > 0 ? e.b : e.a];
      let limit = car.vmax;
      // leader
      const lead = l[idx + 1]; if (lead) { const gap = lead.t - car.t - (LEN[TYPES[lead.type]] + L) / 2; limit = Math.min(limit, Math.max(0, (gap - 2.5) * 0.9)); }
      // closures on the current edge: civilians stop at the barrier line, then U-turn
      const closed = !R.passable(e, false);
      const barrier = e.len * 0.5;
      if (closed && car.t < barrier) { limit = Math.min(limit, Math.max(0, (barrier - 14 - car.t) * 0.6)); if (car.v < 0.5) { car.hazard = true; car.uturnT += dt; if (reroute && car.uturnT > rand(3, 6)) { car.dir = car.dir > 0 ? -1 : 1; car.t = e.len - car.t; car.uturnT = 0; this.stats.rerouted++; } } }
      // intersection control at the end of the edge
      const stopLine = e.len - (R.edges[endNode.edges[0]].width * 0.5 + 4);
      if (!endNode.offmap && car.t > stopLine - 40 && car.t < stopLine + 0.5) {
        const ax = Math.abs(R.nodes[e.b].x - R.nodes[e.a].x) > 1 ? 0 : 1;
        const powered = (power[endNode.district] ?? 1) > 0.5;
        let mustStop = false;
        if (endNode.signal && endNode.edges.length >= 3) {
          if (powered) { const s = g.city.signalGreen(endNode.id, ax as 0 | 1); mustStop = s === 'r' || (s === 'a' && car.t < stopLine - 8); }
          else { mustStop = car.wait < 2.2; if (car.t > stopLine - 3) car.wait += dt; } // dark signals: treat as all-way stop
        }
        if (mustStop) limit = Math.min(limit, Math.max(0, (stopLine - car.t) * 0.7));
      }
      // kinematics
      const acc = limit > car.v ? 3 : -8; car.v = clamp(car.v + acc * dt, 0, Math.max(limit, 0)); if (limit < car.v) car.v = limit;
      car.t += car.v * dt;
      if (car.v < 0.3) { car.stuckT += dt; jam++; } else { car.stuckT = 0; car.hazard = closed && car.t < barrier; }
      if (car.t >= e.len) this.nextEdge(car, e, endNode.id, reroute);
    }
    this.jammed = jam;
    this.write(dt);
  }

  private nextEdge(car: Car, e: REdge, nodeId: number, reroute: boolean) {
    const R = this.game.roads; const node = R.nodes[nodeId]; car.wait = 0;
    if (node.offmap) { // leave the map, re-enter from another highway spur
      const spurs = R.edges.filter(x => R.nodes[x.a].offmap || R.nodes[x.b].offmap); const s = spurs[Math.floor(Math.random() * spurs.length)];
      const fromA = R.nodes[s.a].offmap; this.place(car, s, fromA ? 1 : -1, rand(0, 400)); return;
    }
    let opts = node.edges.filter(id => id !== e.id && !R.edges[id].service);
    if (reroute) { const ok = opts.filter(id => R.passable(R.edges[id], false)); if (ok.length) opts = ok; else opts = [e.id]; if (ok.length < node.edges.length - 1) this.stats.rerouted += 0.1; }
    // prefer staying off the off-map spurs most of the time
    const offs = opts.filter(id => { const x = R.edges[id]; return R.nodes[R.other(x, nodeId)].offmap; });
    if (offs.length && opts.length > offs.length && Math.random() < 0.85) opts = opts.filter(id => !offs.includes(id));
    const nid = opts[Math.floor(Math.random() * opts.length)] ?? e.id; const ne = R.edges[nid];
    const dir: 1 | -1 = ne.a === nodeId ? 1 : -1;
    car.edge = nid; car.dir = dir; car.t = 0; car.lane = Math.min(car.lane, this.lanesPerDir(ne) - 1); car.vmax = ne.speed * rand(0.85, 1.1); car.hazard = false; car.uturnT = 0;
  }

  private write(dt: number) {
    const g = this.game; const R = g.roads; const night = g.sky.night; const blink = Math.sin(g.time * 7) > 0;
    let li = 0;
    for (const car of this.cars) {
      const e = R.edges[car.edge]; const A = R.nodes[car.dir > 0 ? e.a : e.b], B = R.nodes[car.dir > 0 ? e.b : e.a];
      const dx = (B.x - A.x) / e.len, dz = (B.z - A.z) / e.len;
      const off = (car.lane + 0.5) * 3.4 + (e.highway ? 1.4 : 0.4);
      const tx = A.x + dx * car.t - dz * off, tz = A.z + dz * car.t + dx * off;
      if (car.state !== 'dead') { car.x += (tx - car.x) * Math.min(1, dt * 8 + (Math.abs(tx - car.x) > 30 ? 1 : 0)); car.z += (tz - car.z) * Math.min(1, dt * 8 + (Math.abs(tz - car.z) > 30 ? 1 : 0)); const wy = Math.atan2(dx, dz); let dy = wy - car.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); car.yaw += dy * Math.min(1, dt * 6); }
      const y = e.bridge ? 0.5 : 0.08;
      this.q.setFromAxisAngle(this.up, car.yaw); this.m.compose(this.p.set(car.x, y, car.z), this.q, this.s);
      this.bodies[car.type].setMatrixAt(car.slot, this.m); this.glass[car.type].setMatrixAt(car.slot, this.m);
      // lights: front strip + rear strip
      const half = LEN[TYPES[car.type]] / 2; const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
      const dead = car.state === 'dead';
      for (const side of [1, -1]) {
        this.m.compose(this.p.set(car.x + fx * half * side, y + 0.75, car.z + fz * half * side), this.q, this.s); this.lights.setMatrixAt(li, this.m);
        if (dead) this.c.setRGB(0, 0, 0);
        else if (car.hazard && blink) this.c.setRGB(3, 1.6, 0);
        else if (side > 0) this.c.setRGB(0.4 + night * 2.6, 0.4 + night * 2.5, 0.38 + night * 2.2);
        else this.c.setRGB(0.5 + night * 1.5 + (car.v < 1 ? 1 : 0), 0.02, 0.02);
        this.lights.setColorAt(li++, this.c);
      }
    }
    for (const b of this.bodies) { b.instanceMatrix.needsUpdate = true; if (b.instanceColor) b.instanceColor.needsUpdate = true; }
    for (const b of this.glass) b.instanceMatrix.needsUpdate = true;
    this.lights.instanceMatrix.needsUpdate = true; this.lights.instanceColor!.needsUpdate = true;
  }

  blast(pos: THREE.Vector3, r: number) {
    for (const car of this.cars) { if (car.state === 'dead') continue; const d = Math.hypot(car.x - pos.x, car.z - pos.z);
      if (d < r * 0.7 && pos.y < 30) { car.state = 'dead'; car.v = 0; this.bodies[car.type].setColorAt(car.slot, this.c.setRGB(0.05, 0.045, 0.04)); this.stats.destroyed++; const p = new THREE.Vector3(car.x, 0, car.z); if (Math.random() < 0.55) this.game.after(rand(0.6, 4.5), () => { this.game.fx.carExplosion(p); this.game.fx.addFire(p.clone().setY(1), 0.6, 4); }); else if (Math.random() < 0.5) this.game.fx.addFire(p.clone().setY(1), 0.5, 4); }
      else if (d < r * 2) { car.hazard = true; car.v = 0; } }
  }
  /** Incendiary: vehicles in the area catch fire (some fuel tanks go up a little later). */
  ignite(pos: THREE.Vector3, r: number) {
    for (const car of this.cars) { if (car.state === 'dead') continue; const d = Math.hypot(car.x - pos.x, car.z - pos.z); if (d > r) continue;
      car.state = 'dead'; car.v = 0; this.bodies[car.type].setColorAt(car.slot, this.c.setRGB(0.07, 0.05, 0.04)); this.stats.destroyed++; const p = new THREE.Vector3(car.x, 1, car.z);
      this.game.fx.addFire(p, 0.7, 4); if (Math.random() < 0.4) this.game.after(rand(2, 8), () => this.game.fx.carExplosion(p.clone().setY(0))); }
    for (const b of this.bodies) if (b.instanceColor) b.instanceColor.needsUpdate = true;
  }
  /** Tracked vehicles flatten cars in their way. */
  crush(pos: THREE.Vector3, r: number) { for (const car of this.cars) { if (car.state === 'dead') continue; if (Math.hypot(car.x - pos.x, car.z - pos.z) < r) { car.state = 'dead'; car.v = 0; this.bodies[car.type].setColorAt(car.slot, this.c.setRGB(0.12, 0.11, 0.1)); this.stats.destroyed++; this.bodies[car.type].instanceColor!.needsUpdate = true; } } }
  /** DOT tow crews clear wrecks during recovery. */
  clearWrecks() { const R = this.game.roads; const cityEdges = R.edges.filter(e => !R.nodes[e.a].offmap && !R.nodes[e.b].offmap && !e.service); for (const car of this.cars) if (car.state === 'dead') { const e = cityEdges[Math.floor(Math.random() * cityEdges.length)]; this.place(car, e, 1, rand(0, e.len)); this.bodies[car.type].setColorAt(car.slot, this.c.setHex(0x8d9296)); } }
}
