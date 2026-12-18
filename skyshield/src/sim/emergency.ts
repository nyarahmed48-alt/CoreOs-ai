import * as THREE from 'three';
import type { Game } from '../core/game';
import { serviceVehicle, ServiceKind, Model, jerseyBarrier, trafficCone, roadClosedSign } from '../models/models';
import type { Facility } from '../world/infrastructure';
import type { REdge } from './roads';
import { rand } from '../core/rng';
import { Kit, MAT } from '../models/kit';

type IncType = 'fire' | 'collapse' | 'casualty' | 'road' | 'reopen' | 'repair';
interface Incident { id: number; type: IncType; pos: THREE.Vector3; fireId?: number; edge?: REdge; casualties: number; created: number; units: Unit[]; done: boolean; facility?: Facility; label: string }
interface Unit {
  id: number; kind: ServiceKind; model: Model; home: Facility; state: 'idle' | 'enroute' | 'onscene' | 'transport' | 'returning';
  path: THREE.Vector3[]; pi: number; pos: THREE.Vector3; yaw: number; inc?: Incident; workT: number; carrying: number; dispatchedAt: number; crew?: THREE.Group; speed: number;
}

/** Fire / Police / EMS / DOT / Utility dispatch and on-scene behaviour. */
export class Emergency {
  units: Unit[] = []; incidents: Incident[] = []; private nextId = 1; private thinkT = 0; private flashT = 0;
  closures = new Map<number, THREE.Group>(); pendingClose = new Set<number>(); manualClosed = new Set<number>();
  stats = { responses: 0, responseSum: 0, transported: 0, firesOut: 0 };
  private v = new THREE.Vector3(); private water: THREE.Vector3[] = [];

  constructor(private game: Game) {
    game.events.on('fireStarted', (f: { id: number; pos: THREE.Vector3; facility?: string }) => this.add('fire', f.pos, { fireId: f.id, label: f.facility ? `Fire at ${f.facility}` : 'Structure fire' }));
    game.events.on('fireOut', () => this.stats.firesOut++);
    game.events.on('collapseStart', (b: { def: { x: number; z: number; id: number } }) => this.add('collapse', new THREE.Vector3(b.def.x, 0, b.def.z), { label: `Collapse — Building #${b.def.id}` }));
    game.events.on('casualties', (p: THREE.Vector3, n: number) => { const ex = this.incidents.find(i => !i.done && i.type === 'casualty' && i.pos.distanceTo(p) < 80); if (ex) ex.casualties += n; else this.add('casualty', p, { casualties: n, label: `${n} casualties` }); });
    game.events.on('roadBlocked', (e: REdge) => this.requestClose(e, false));
  }

  build() {
    const g = this.game;
    const spawn = (kind: ServiceKind, home: Facility, k: number) => {
      const model = serviceVehicle(kind); const pos = home.pos.clone().setY(0).add(new THREE.Vector3(-home.w * 0.25 + k * 7, 0, home.d * 0.38)); model.root.position.copy(pos); g.scene.add(model.root);
      this.units.push({ id: this.units.length, kind, model, home, state: 'idle', path: [], pi: 0, pos, yaw: 0, workT: 0, carrying: 0, dispatchedAt: 0, speed: kind === 'fire' || kind === 'ladder' ? 20 : 25 });
    };
    for (const f of g.infra.byKind('fire')) { spawn('fire', f, 0); spawn('fire', f, 1); spawn('ladder', f, 2); }
    for (const f of g.infra.byKind('police')) for (let k = 0; k < 3; k++) spawn('police', f, k);
    for (const f of g.infra.byKind('hospital')) for (let k = 0; k < 4; k++) spawn('ems', f, k);
    for (const f of g.infra.byKind('dot')) { for (let k = 0; k < 6; k++) spawn('dot', f, k); spawn('utility', f, 6); spawn('utility', f, 7); spawn('utility', f, 8); }
  }

  add(type: IncType, pos: THREE.Vector3, o: Partial<Incident> = {}): Incident {
    const inc: Incident = { id: this.nextId++, type, pos: pos.clone(), casualties: 0, created: this.game.time, units: [], done: false, label: type, ...o };
    this.incidents.push(inc); return inc;
  }

  // ---------------- DOT closures
  requestClose(e: REdge, manual: boolean) {
    if (manual) this.manualClosed.add(e.id);
    if (this.closures.has(e.id) || this.pendingClose.has(e.id)) return;
    this.pendingClose.add(e.id); e.dotAssigned = true;
    this.add('road', this.game.roads.edgePoint(e, 0.5), { edge: e, label: `Close ${e.name}` });
  }
  requestReopen(e: REdge) {
    this.manualClosed.delete(e.id);
    if (!this.closures.has(e.id)) { this.pendingClose.delete(e.id); e.dotAssigned = false; this.incidents = this.incidents.filter(i => !(i.type === 'road' && i.edge === e && !i.done)); return; }
    this.add('reopen', this.game.roads.edgePoint(e, 0.5), { edge: e, label: `Reopen ${e.name}` });
  }
  private placeBarriers(e: REdge) {
    const R = this.game.roads; const A = R.nodes[e.a], B = R.nodes[e.b]; const grp = new THREE.Group(); const ang = Math.atan2(B.x - A.x, B.z - A.z);
    for (const t of [0.12, 0.88]) {
      const p = R.edgePoint(e, t); const across = new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang));
      const n = Math.ceil(e.width / 3.6);
      for (let k = 0; k < n; k++) { const j = jerseyBarrier(); j.position.copy(p).addScaledVector(across, (k - (n - 1) / 2) * 3.6); j.rotation.y = ang + Math.PI / 2; grp.add(j); }
      for (let k = 0; k < 6; k++) { const c = trafficCone(); c.position.copy(p).addScaledVector(across, (k - 2.5) * e.width / 6).add(new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang)).multiplyScalar(t < 0.5 ? -8 : 8)); grp.add(c); }
      const s = roadClosedSign(); s.position.copy(p).add(new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang)).multiplyScalar(t < 0.5 ? -14 : 14)); s.rotation.y = ang + (t < 0.5 ? Math.PI : 0); grp.add(s);
    }
    if (e.bridge) grp.position.y = 0.45;
    this.game.scene.add(grp); this.closures.set(e.id, grp); e.closedDOT = true; this.pendingClose.delete(e.id);
    this.game.events.emit('roadClosed', e);
  }
  private removeBarriers(e: REdge) { const g = this.closures.get(e.id); if (g) this.game.scene.remove(g); this.closures.delete(e.id); e.closedDOT = false; e.dotAssigned = false; this.game.events.emit('roadOpened', e); }

  // ---------------- dispatch
  private dispatch(u: Unit, inc: Incident) {
    const g = this.game; u.inc = inc; inc.units.push(u); u.state = 'enroute'; u.dispatchedAt = g.time;
    u.path = this.route(u.pos, inc.pos); u.pi = 0;
  }
  private route(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    const R = this.game.roads; const a = R.nearestNode(from.x, from.z), b = R.nearestNode(to.x, to.z);
    const nodes = R.path(a, b, true) ?? [a, b]; const pts = nodes.map(n => new THREE.Vector3(R.nodes[n].x, 0, R.nodes[n].z));
    pts.push(to.clone().setY(0)); return pts;
  }
  private nearestIdle(kinds: ServiceKind[], pos: THREE.Vector3) {
    let best: Unit | undefined, bd = Infinity; for (const u of this.units) { if ((u.state !== 'idle' && u.state !== 'returning') || !kinds.includes(u.kind)) continue; const d = u.pos.distanceTo(pos); if (d < bd) { bd = d; best = u; } } return best;
  }

  update(dt: number) {
    const g = this.game; this.thinkT -= dt; this.flashT += dt;
    if (this.thinkT <= 0) { this.thinkT = 1;
      const pri = (i: Incident) => i.type === 'road' && i.edge && this.manualClosed.has(i.edge.id) ? 0 : i.type === 'fire' ? 1 : i.type === 'casualty' ? 2 : i.type === 'collapse' ? 3 : i.type === 'road' ? 4 : 5;
      for (const inc of [...this.incidents].sort((a, b) => pri(a) - pri(b))) {
        if (inc.done) continue;
        const has = (k: ServiceKind[]) => inc.units.filter(u => k.includes(u.kind)).length;
        if (inc.type === 'fire') { const f = inc.fireId ? g.fx.fireById(inc.fireId) : undefined; if (!f) { inc.done = true; continue; } const need = f.radius > 12 || f.gas ? 2 : 1; if (has(['fire', 'ladder']) < need) { const u = this.nearestIdle(has(['ladder']) ? ['fire'] : ['ladder', 'fire'], inc.pos); if (u) this.dispatch(u, inc); } }
        if (inc.type === 'collapse') { if (has(['police']) < 1) { const u = this.nearestIdle(['police'], inc.pos); if (u) this.dispatch(u, inc); } if (g.time - inc.created > 90 && !inc.units.some(u => u.state !== 'idle')) inc.done = true; }
        if (inc.type === 'casualty') { if (inc.casualties <= 0) { inc.done = true; continue; } if (has(['ems']) < Math.min(2, Math.ceil(inc.casualties / 3))) { const u = this.nearestIdle(['ems'], inc.pos); if (u) this.dispatch(u, inc); } if (has(['police']) < 1 && inc.casualties > 2) { const u = this.nearestIdle(['police'], inc.pos); if (u) this.dispatch(u, inc); } }
        if ((inc.type === 'road' || inc.type === 'reopen') && has(['dot']) < 1) { const u = this.nearestIdle(['dot'], inc.pos); if (u) this.dispatch(u, inc); }
        if (inc.type === 'repair' && has(['utility']) < 1) { const u = this.nearestIdle(['utility'], inc.pos); if (u) this.dispatch(u, inc); }
      }
      this.incidents = this.incidents.filter(i => !i.done || i.units.length);
      // recovery: utility crews to damaged power/water/comms; DOT clears debris
      if (g.waves.state === 'RECOVERY') {
        for (const f of g.infra.list) if (['powerplant', 'substation', 'water', 'comms', 'gasfield'].includes(f.kind) && f.hp < f.maxHp * 0.95 && !f.repairing && !this.incidents.some(i => i.facility === f && !i.done)) this.add('repair', f.pos.clone().setY(0), { facility: f, label: `Repair ${f.name}` });
        for (const e of g.roads.edges) if (e.blocked > 0 && this.closures.has(e.id) && !this.incidents.some(i => i.edge === e && !i.done && i.type === 'reopen')) this.add('reopen', g.roads.edgePoint(e, 0.5), { edge: e, label: `Clear debris ${e.name}` });
      }
    }
    // movement & on-scene work
    const flash = Math.floor(this.flashT * 5) % 2 === 0;
    for (const u of this.units) {
      const lit = u.state === 'enroute' || u.state === 'onscene' || u.state === 'transport';
      if (u.model.lights) for (const l of u.model.lights) l.visible = lit && (l.name.startsWith('lbA') ? flash : l.name.startsWith('lbB') ? !flash : true);
      if (u.state === 'enroute' || u.state === 'transport' || u.state === 'returning') this.drive(u, dt);
      else if (u.state === 'onscene') this.work(u, dt);
      if (u.crew) u.crew.visible = u.state === 'onscene';
    }
  }

  private drive(u: Unit, dt: number) {
    const tgt = u.path[u.pi]; if (!tgt) { this.arrive(u); return; }
    const d = this.v.copy(tgt).sub(u.pos); d.y = 0; const dist = d.length();
    const stopShort = u.pi === u.path.length - 1 && u.state === 'enroute' ? (u.kind === 'fire' || u.kind === 'ladder' ? 22 : 14) : 0.5;
    if (dist < Math.max(2.5, stopShort)) { u.pi++; if (u.pi >= u.path.length) this.arrive(u); return; }
    const sp = Math.min(u.speed * (u.state === 'returning' ? 0.7 : 1), dist * 2) * dt;
    const wy = Math.atan2(d.x, d.z); let dy = wy - u.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); u.yaw += dy * Math.min(1, dt * 5);
    u.pos.x += Math.sin(u.yaw) * sp; u.pos.z += Math.cos(u.yaw) * sp;
    // drive on the right side of the road
    const off = 2.4; u.model.root.position.set(u.pos.x - Math.cos(u.yaw) * off * 0, 0.1, u.pos.z);
    u.model.root.rotation.y = u.yaw;
  }

  private arrive(u: Unit) {
    const g = this.game;
    if (u.state === 'returning') { u.state = 'idle'; u.inc = undefined; return; }
    if (u.state === 'transport') { // deliver patients to hospital
      const h = u.home; h.occupied = Math.min(h.beds ?? 0, (h.occupied ?? 0) + u.carrying); this.stats.transported += u.carrying; u.carrying = 0;
      g.events.emit('patientsDelivered', h); u.state = 'idle'; u.inc = undefined; return;
    }
    u.state = 'onscene'; u.workT = 0;
    if (u.inc) { this.stats.responses++; this.stats.responseSum += g.time - u.dispatchedAt; }
    if ((u.kind === 'fire' || u.kind === 'ladder' || u.kind === 'police') && !u.crew) { u.crew = this.crewGroup(u.kind === 'police' ? 0x1c2a44 : 0xc8a64a); g.scene.add(u.crew); }
    if (u.crew) { u.crew.position.copy(u.pos).add(new THREE.Vector3(Math.cos(u.yaw) * 3.5, 0.1, -Math.sin(u.yaw) * 3.5)); u.crew.rotation.y = u.yaw; }
  }
  private crewGroup(color: number) {
    const k = new Kit(); const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
    for (let i = 0; i < 3; i++) { k.cyl(0.2, 0.18, 1.1, mat, i * 1.1 - 1.1, 1.0, i % 2, 0, 0, 0, 6); k.sphere(0.16, MAT.offwhite, i * 1.1 - 1.1, 1.75, i % 2, 1, 1, 1, 6); }
    return k.build();
  }

  private work(u: Unit, dt: number) {
    const g = this.game; const inc = u.inc; u.workT += dt;
    if (!inc) { this.goHome(u); return; }
    switch (u.kind) {
      case 'fire': case 'ladder': {
        const f = inc.fireId ? g.fx.fireById(inc.fireId) : undefined;
        if (!f) { this.release(u); return; }
        f.suppress += u.kind === 'ladder' ? 1.4 : 1;
        // hose / aerial monitor water stream (affected by water pressure)
        const nozzle = this.v.copy(u.pos).setY(u.kind === 'ladder' ? 14 : 3);
        const pres = g.infra.water; const dir = f.pos.clone().sub(nozzle); const dist = dir.length(); dir.normalize();
        const flight = Math.max(0.6, dist / (28 * (0.4 + 0.6 * pres)));
        for (let k = 0; k < 3; k++) g.fx.smoke.emit({ x: nozzle.x, y: nozzle.y, z: nozzle.z, vx: dir.x * dist / flight + rand(-1, 1), vy: dir.y * dist / flight + 9.81 * flight * 0.5 * 0.4 + rand(-1, 1), vz: dir.z * dist / flight + rand(-1, 1), life: flight * 1.2, size0: 0.6, size1: 2.4 * pres + 0.4, r: 0.85, g: 0.92, b: 1, a: 0.55 * (0.3 + pres), a1: 0, grav: 0.4, drag: 0.1, wind: 0.05, fadeIn: 0.02 });
        if (Math.random() < dt * 4) g.fx.trail(f.pos, f.radius * 0.4, 'steam');
        break;
      }
      case 'police': if (u.workT > 70) this.release(u); break;
      case 'ems': {
        if (u.workT > 12) { const n = g.peds.evacuate(inc.pos, 90, 4); const take = Math.max(n, Math.min(inc.casualties, 3)); inc.casualties = Math.max(0, inc.casualties - take); u.carrying = take;
          // nearest hospital with capacity
          const hs = g.infra.byKind('hospital').filter(h => g.infra.online(h) && (h.occupied ?? 0) < (h.beds ?? 0)).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos));
          const h = hs[0] ?? u.home; u.home = h; inc.units = inc.units.filter(x => x !== u); if (inc.casualties <= 0) inc.done = true;
          u.state = 'transport'; u.path = this.route(u.pos, h.pos.clone().setY(0).add(new THREE.Vector3(0, 0, h.d * 0.38))); u.pi = 0; u.inc = undefined; }
        break;
      }
      case 'dot': {
        const e = inc.edge!; if (u.workT < 6) break;
        if (inc.type === 'road') { if (!this.closures.has(e.id)) this.placeBarriers(e); this.release(u); }
        else if (inc.type === 'reopen') {
          if (e.blocked > 0) { if (g.waves.state !== 'ACTIVE') { e.blocked -= dt / 25; if (Math.random() < dt * 3) g.fx.dustCloud(g.roads.edgePoint(e, 0.5).setY(1), 8, 1); } if (e.blocked > 0) break; }
          if (!this.manualClosed.has(e.id)) this.removeBarriers(e); this.release(u);
        }
        break;
      }
      case 'utility': { const f = inc.facility; if (!f) { this.release(u); return; } f.repairing = true; if (Math.random() < dt * 2) g.fx.sparks(f.pos.clone().setY(4), 4, 6, true); if (f.hp >= f.maxHp * 0.95) { f.repairing = false; f.tripped = 0; this.release(u); g.events.emit('facilityRepaired', f); } break; }
    }
  }
  private release(u: Unit) { if (u.inc) { u.inc.units = u.inc.units.filter(x => x !== u); if (!u.inc.units.length && (u.inc.type === 'road' || u.inc.type === 'reopen' || u.inc.type === 'repair' || u.inc.type === 'fire')) u.inc.done = true; } this.goHome(u); }
  private goHome(u: Unit) { u.inc = undefined; u.state = 'returning'; u.path = this.route(u.pos, u.home.pos.clone().setY(0).add(new THREE.Vector3(0, 0, u.home.d * 0.38))); u.pi = 0; }

  get activeIncidents() { return this.incidents.filter(i => !i.done); }
  get avgResponse() { return this.stats.responses ? this.stats.responseSum / this.stats.responses : 0; }
  unitsBusy(kind: ServiceKind) { const all = this.units.filter(u => u.kind === kind); return [all.filter(u => u.state !== 'idle').length, all.length]; }
}
