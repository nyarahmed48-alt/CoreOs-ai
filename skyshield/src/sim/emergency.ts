import * as THREE from 'three';
import { std } from '../core/materials';
import type { Game } from '../core/game';
import { serviceVehicle, ServiceKind, Model, jerseyBarrier, trafficCone, roadClosedSign } from '../models/models';
import type { Facility } from '../world/infrastructure';
import type { REdge } from './roads';
import { rand } from '../core/rng';
const REPAIRABLE = ['powerplant', 'substation', 'gasfield', 'tankfarm', 'water', 'comms'];
import { Kit, MAT } from '../models/kit';

let bTex: THREE.Texture | undefined;
function beaconTex() { if (bTex) return bTex; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.22, 'rgba(255,255,255,0.85)'); g.addColorStop(0.5, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); x.fillStyle = 'rgba(255,255,255,0.95)'; x.fillRect(26, 14, 12, 36); x.fillRect(14, 26, 36, 12); return (bTex = new THREE.CanvasTexture(c)); }

type IncType = 'fire' | 'collapse' | 'casualty' | 'road' | 'reopen' | 'repair' | 'manual' | 'engineer';
interface Incident { id: number; type: IncType; pos: THREE.Vector3; fireId?: number; edge?: REdge; casualties: number; created: number; units: Unit[]; done: boolean; facility?: Facility; label: string }
interface Unit {
  id: number; kind: ServiceKind; model: Model; home: Facility; base: Facility; beacon: THREE.Sprite; retire: boolean; leader?: Unit; slot?: number; state: 'idle' | 'enroute' | 'onscene' | 'transport' | 'returning' | 'escort';
  path: THREE.Vector3[]; pi: number; pos: THREE.Vector3; yaw: number; inc?: Incident; workT: number; carrying: number; dispatchedAt: number; crew?: THREE.Group; speed: number;
}

/** Fire / Police / EMS / DOT / Utility dispatch and on-scene behaviour. */
export class Emergency {
  units: Unit[] = []; incidents: Incident[] = []; private nextId = 1; private nextUnit = 1; private thinkT = 0; private flashT = 0;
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

  private homes(kind: ServiceKind): Facility[] { const g = this.game.infra; return kind === 'fire' || kind === 'ladder' ? g.byKind('fire') : kind === 'police' ? g.byKind('police') : kind === 'ems' ? g.byKind('hospital') : g.byKind('dot'); }
  static LABEL: Record<ServiceKind, string> = { fire: '🚒 Fire engines', ladder: '🚒 Ladder trucks', police: '🚓 Police cars', ems: '🚑 Ambulances', dot: '🚧 DOT trucks', utility: '🔧 Utility crews', engineer: '🛠 Engineering rigs' };
  private spawn(kind: ServiceKind, home: Facility) {
    const g = this.game; const k = this.units.filter(u => u.base === home).length;
    const model = serviceVehicle(kind); model.root.scale.setScalar(1.15);
    const pos = home.pos.clone().setY(0).add(new THREE.Vector3(-home.w * 0.32 + (k % 7) * 7.5, 0, home.d * 0.38 - Math.floor(k / 7) * 10)); model.root.position.copy(pos); g.scene.add(model.root);
    const col = { fire: 0xff2a1a, ladder: 0xff2a1a, police: 0x3a6bff, ems: 0xffffff, dot: 0xffa020, utility: 0xffe040, engineer: 0xffc020 }[kind];
    const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: beaconTex(), color: col, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true })); beacon.renderOrder = 19; beacon.visible = false; g.scene.add(beacon);
    this.units.push({ id: this.nextUnit++, kind, model, home, base: home, state: 'idle', path: [], pi: 0, pos, yaw: 0, workT: 0, carrying: 0, dispatchedAt: 0, speed: kind === 'fire' || kind === 'ladder' || kind === 'engineer' ? 30 : 36, beacon, retire: false });
  }
  build() { const f = this.game.settings.fleet; for (const k of Object.keys(f) as ServiceKind[]) this.setFleet(k, f[k], false); }
  /** Change how many vehicles of a kind each station has. Extra idle vehicles leave at once; busy ones retire when back at base. */
  setFleet(kind: ServiceKind, n: number, announce = true) {
    for (const home of this.homes(kind)) {
      const mine = this.units.filter(u => u.kind === kind && u.base === home && !u.retire);
      for (let i = mine.length; i < n; i++) this.spawn(kind, home);
      const extra = mine.length - n; if (extra > 0) for (const u of mine.sort((a, b) => (a.state === 'idle' ? 0 : 1) - (b.state === 'idle' ? 0 : 1)).slice(0, extra)) { if (u.state === 'idle') this.dispose(u); else u.retire = true; }
    }
    if (announce) this.game.ui.toast(`${Emergency.LABEL[kind]}: ${n} per station`, 'info');
  }
  private dispose(u: Unit) { this.game.scene.remove(u.model.root, u.beacon); if (u.crew) this.game.scene.remove(u.crew); if (u.inc) u.inc.units = u.inc.units.filter(x => x !== u); this.units = this.units.filter(x => x !== u); }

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
  /** Enemy armour drives through a DOT roadblock. */
  smash(e: REdge, p: THREE.Vector3) { if (!this.closures.has(e.id)) return; this.removeBarriers(e); this.manualClosed.delete(e.id); this.game.fx.debrisBurst(p.clone().setY(1), 14, 10, 'concrete'); this.game.fx.dustCloud(p.clone().setY(1), 10, 4); this.game.ui.toast(`⚠ Enemy armour smashed through the roadblock on ${e.name}`, 'alert'); }
  private removeBarriers(e: REdge) { const g = this.closures.get(e.id); if (g) this.game.scene.remove(g); this.closures.delete(e.id); e.closedDOT = false; e.dotAssigned = false; this.game.events.emit('roadOpened', e); }

  // ---------------- player dispatch
  /** Send the nearest available unit of a kind to any map point. It works on whatever it finds there, then holds position. */
  dispatchTo(kind: ServiceKind | 'convoy', p: THREE.Vector3): string {
    if (kind === 'convoy') { const f = this.game.infra.list.filter(x => REPAIRABLE.includes(x.kind)).sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0]; return f ? this.sendEngineers(f) : 'No facility to repair'; }
    const u = this.nearestIdle([kind], p) ?? this.nearestAny(kind, p); if (!u) return `No ${Emergency.LABEL[kind].slice(3).toLowerCase()} available — raise the fleet size`;
    if (u.inc) u.inc.units = u.inc.units.filter(x => x !== u); if (u.state === 'transport') return 'Unit busy transporting patients';
    const inc = this.add('manual', p.clone().setY(0), { label: `Manual dispatch: ${Emergency.LABEL[kind].slice(3)}` }); this.dispatch(u, inc);
    return `${Emergency.LABEL[kind].split(' ')[0]} dispatched — ${Math.round(u.pos.distanceTo(p))} m away`;
  }
  /** Engineering rig with police, fire and ambulance escort to repair a power / gas / water / comms facility. */
  sendEngineers(f: Facility): string {
    const lead = this.nearestIdle(['engineer'], f.pos); if (!lead) return 'No engineering rig available — raise the fleet size';
    const inc = this.add('engineer', f.pos.clone().setY(0), { facility: f, label: `Engineers → ${f.name}` }); this.dispatch(lead, inc);
    let slot = 0; for (const k of ['police', 'fire', 'ems'] as ServiceKind[]) { const e = this.nearestIdle([k], lead.pos); if (!e) continue; if (e.inc) e.inc.units = e.inc.units.filter(x => x !== e); e.inc = undefined; e.state = 'escort'; e.leader = lead; e.slot = ++slot; e.workT = 0; e.path = []; e.pi = 0; }
    return `🛠 Engineering convoy (${slot} escorts) heading to ${f.name}`;
  }
  /** Recall every unit you dispatched manually (and escorts). */
  recall() { let n = 0; for (const u of this.units) if ((u.inc && (u.inc.type === 'manual' || u.inc.type === 'engineer')) || u.state === 'escort') { if (u.inc) u.inc.done = true; u.leader = undefined; this.goHome(u); n++; } return n; }
  private nearestAny(kind: ServiceKind, p: THREE.Vector3) { return this.units.filter(u => u.kind === kind && u.state !== 'escort' && u.state !== 'transport').sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0]; }

  /** Escorts drive in convoy behind their leader, then form a perimeter on scene. */
  private follow(u: Unit, dt: number) {
    const l = u.leader; const g = this.game;
    if (!l || !this.units.includes(l) || l.state === 'returning' || l.state === 'idle') { u.leader = undefined; this.goHome(u); return; }
    const fwd = new THREE.Vector3(Math.sin(l.yaw), 0, Math.cos(l.yaw)); let tgt: THREE.Vector3;
    if (l.state === 'onscene') { const a = (u.slot ?? 1) * 2.1; tgt = l.pos.clone().add(new THREE.Vector3(Math.cos(a) * 22, 0, Math.sin(a) * 22)); }
    else tgt = l.pos.clone().addScaledVector(fwd, -(11 + (u.slot ?? 1) * 11));
    // far from the convoy: drive the road network to rendezvous
    if (tgt.distanceTo(u.pos) > 90) { const end = u.path[u.path.length - 1]; if (!end || u.pi >= u.path.length || end.distanceTo(l.pos) > 120) { u.path = this.route(u.pos, l.pos); u.pi = u.path.length > 2 && u.path[1].distanceTo(u.pos) < u.path[0].distanceTo(u.path[1]) ? 1 : 0; }
      const saved = u.speed; u.speed = saved * 1.3; const st = u.state; u.state = 'enroute'; this.drive(u, dt); u.state = st; u.speed = saved; return; }
    const d = tgt.sub(u.pos); d.y = 0; const dist = d.length();
    if (dist > 1.5) { const sp = Math.min(u.speed * 1.25, dist * 1.8) * dt; const wy = Math.atan2(d.x, d.z); let dy = wy - u.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); u.yaw += dy * Math.min(1, dt * 5); u.pos.x += Math.sin(u.yaw) * sp; u.pos.z += Math.cos(u.yaw) * sp; u.model.root.position.set(u.pos.x, 0.1, u.pos.z); u.model.root.rotation.y = u.yaw; }
    if (l.state === 'onscene' && (u.kind === 'fire' || u.kind === 'ladder')) { const f = g.fx.fires.filter(x => x.pos.distanceTo(u.pos) < 160).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos))[0]; if (f) this.spray(u, f); }
  }
  private spray(u: Unit, f: { pos: THREE.Vector3; radius: number; suppress: number }) {
    const g = this.game; f.suppress += u.kind === 'ladder' ? 1.4 : 1;
    const nozzle = this.v.copy(u.pos).setY(u.kind === 'ladder' ? 14 : 3);
    const pres = g.infra.water; const dir = f.pos.clone().sub(nozzle); const dist = dir.length(); dir.normalize();
    const flight = Math.max(0.6, dist / (28 * (0.4 + 0.6 * pres)));
    for (let k = 0; k < 3; k++) g.fx.smoke.emit({ x: nozzle.x, y: nozzle.y, z: nozzle.z, vx: dir.x * dist / flight + rand(-1, 1), vy: dir.y * dist / flight + 9.81 * flight * 0.5 * 0.4 + rand(-1, 1), vz: dir.z * dist / flight + rand(-1, 1), life: flight * 1.2, size0: 0.6, size1: 2.4 * pres + 0.4, r: 0.85, g: 0.92, b: 1, a: 0.55 * (0.3 + pres), a1: 0, grav: 0.4, drag: 0.1, wind: 0.05, fadeIn: 0.02 });
    if (Math.random() < 0.05) g.fx.trail(f.pos, f.radius * 0.4, 'steam');
  }

  // ---------------- dispatch
  private dispatch(u: Unit, inc: Incident) {
    const g = this.game; u.inc = inc; inc.units.push(u); u.state = 'enroute'; u.dispatchedAt = g.time;
    u.path = this.route(u.pos, inc.pos); u.pi = 0;
  }
  private route(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    const R = this.game.roads; const a = R.nearestNode(from.x, from.z), b = R.nearestNode(to.x, to.z);
    const nodes = R.path(a, b, true) ?? [a, b]; const pts = nodes.map(n => new THREE.Vector3(R.nodes[n].x, 0, R.nodes[n].z));
    pts.push(this.curbside(to, pts[pts.length - 1])); return pts;
  }
  /** Where a vehicle actually parks for a job: at the edge of a facility, or at the kerb of the nearest road — never inside a block. */
  private curbside(to: THREE.Vector3, last: THREE.Vector3): THREE.Vector3 {
    const g = this.game;
    for (const f of g.infra.list) if (Math.abs(to.x - f.pos.x) < f.w / 2 + 4 && Math.abs(to.z - f.pos.z) < f.d / 2 + 4) { // facility: stop at its perimeter on the approach side
      const d = new THREE.Vector3(last.x - f.pos.x, 0, last.z - f.pos.z); const k = Math.min((f.w / 2 + 4) / Math.max(0.01, Math.abs(d.x)), (f.d / 2 + 4) / Math.max(0.01, Math.abs(d.z))); return f.pos.clone().setY(0).addScaledVector(d, Math.min(1, k)); }
    const { edge, t, dist } = g.roads.nearestEdge(to.x, to.z); if (dist > 90) return to.clone().setY(0);
    const p = g.roads.edgePoint(edge, t); const side = new THREE.Vector3(to.x - p.x, 0, to.z - p.z); const sl = side.length();
    if (sl > 0.01) p.addScaledVector(side.divideScalar(sl), Math.min(sl, edge.width / 2 - 2.2)); return p;
  }
  /** After a job: go straight to the most urgent nearby job of the same kind instead of driving back to base. */
  private chain(u: Unit): boolean {
    const g = this.game; let best: Incident | undefined, bd = 3500;
    for (const i of this.incidents) { if (i.done || i.type === 'manual' || i.type === 'engineer') continue; const has = i.units.filter(x => x.kind === u.kind || ((x.kind === 'fire' || x.kind === 'ladder') && (u.kind === 'fire' || u.kind === 'ladder'))).length;
      let need = 0;
      if ((u.kind === 'fire' || u.kind === 'ladder') && i.type === 'fire') { const f = i.fireId ? g.fx.fireById(i.fireId) : undefined; if (!f) continue; need = this.fireNeed(f); }
      else if (u.kind === 'ems' && i.type === 'casualty' && i.casualties > 0) need = Math.min(3, Math.ceil(i.casualties / 3));
      else if (u.kind === 'police' && (i.type === 'collapse' || (i.type === 'casualty' && i.casualties > 2))) need = 1;
      else if (u.kind === 'dot' && (i.type === 'road' || i.type === 'reopen')) need = 1;
      else if (u.kind === 'utility' && i.type === 'repair') need = 1;
      if (has >= need) continue; const d = i.pos.distanceTo(u.pos) * (has === 0 ? 0.6 : 1); if (d < bd) { bd = d; best = i; } }
    if (!best) return false; this.dispatch(u, best); return true;
  }
  private fireNeed(f: { radius: number; gas: boolean; spots: unknown[]; intensity: number }) { return f.gas || f.radius > 12 || f.spots.length > 3 ? 3 : f.intensity > 0.6 ? 2 : 1; }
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
        if (inc.type === 'fire') { const f = inc.fireId ? g.fx.fireById(inc.fireId) : undefined; if (!f) { inc.done = true; continue; } const need = this.fireNeed(f); if (has(['fire', 'ladder']) < need) { const u = this.nearestIdle(has(['ladder']) ? ['fire'] : ['ladder', 'fire'], inc.pos); if (u) this.dispatch(u, inc); } }
        if (inc.type === 'collapse') { if (has(['police']) < 1) { const u = this.nearestIdle(['police'], inc.pos); if (u) this.dispatch(u, inc); } if (g.time - inc.created > 90 && !inc.units.some(u => u.state !== 'idle')) inc.done = true; }
        if (inc.type === 'casualty') { if (inc.casualties <= 0) { inc.done = true; continue; } if (has(['ems']) < Math.min(2, Math.ceil(inc.casualties / 3))) { const u = this.nearestIdle(['ems'], inc.pos); if (u) this.dispatch(u, inc); } if (has(['police']) < 1 && inc.casualties > 2) { const u = this.nearestIdle(['police'], inc.pos); if (u) this.dispatch(u, inc); } }
        if ((inc.type === 'road' || inc.type === 'reopen') && has(['dot']) < 1) { const u = this.nearestIdle(['dot'], inc.pos); if (u) this.dispatch(u, inc); }
        if (inc.type === 'repair' && has(['utility']) < 1) { const u = this.nearestIdle(['utility'], inc.pos); if (u) this.dispatch(u, inc); }
      }
      this.incidents = this.incidents.filter(i => !i.done || i.units.length);
      // recovery: utility crews to damaged power/water/comms; DOT clears debris
      // utility crews and engineering convoys deploy automatically to damaged or tripped infrastructure
      for (const f of g.infra.list) { if (!REPAIRABLE.includes(f.kind) || (f.hp >= f.maxHp * 0.9 && f.tripped <= 0) || this.incidents.some(i => i.facility === f && !i.done)) continue;
        if (g.settings.autoEngineers && f.hp < f.maxHp * 0.55 && this.units.some(u => u.kind === 'engineer' && (u.state === 'idle' || u.state === 'returning'))) { const msg = this.sendEngineers(f); g.ui.toast(msg, 'info'); }
        else this.add('repair', f.pos.clone().setY(0), { facility: f, label: `Repair ${f.name}` }); }
      if (g.waves.state === 'RECOVERY') {
        for (const e of g.roads.edges) if (e.blocked > 0 && this.closures.has(e.id) && !this.incidents.some(i => i.edge === e && !i.done && i.type === 'reopen')) this.add('reopen', g.roads.edgePoint(e, 0.5), { edge: e, label: `Clear debris ${e.name}` });
      }
    }
    // movement & on-scene work
    const flash = Math.floor(this.flashT * 5) % 2 === 0;
    const cam = g.camera.position; const show = g.settings.svcHighlight;
    for (const u of [...this.units]) {
      const lit = u.state === 'enroute' || u.state === 'onscene' || u.state === 'transport' || u.state === 'escort';
      { const b = u.beacon; const d = cam.distanceTo(u.pos); b.visible = show && lit && d > 70; if (b.visible) { b.position.copy(u.pos).setY(9); b.scale.setScalar(Math.min(d * 0.0105, 84)); const m = b.material as THREE.SpriteMaterial; m.opacity = flash ? 1 : 0.45;
        if (u.kind === 'police') m.color.setHex(flash ? 0xff2020 : 0x2a5bff); } }
      if (u.model.lights) for (const l of u.model.lights) l.visible = lit && (l.name.startsWith('lbA') ? flash : l.name.startsWith('lbB') ? !flash : true);
      if (u.state === 'enroute' || u.state === 'transport' || u.state === 'returning') this.drive(u, dt);
      else if (u.state === 'onscene') this.work(u, dt);
      else if (u.state === 'escort') this.follow(u, dt);
      if (u.crew) u.crew.visible = u.state === 'onscene' || (u.state === 'escort' && u.leader?.state === 'onscene');
    }
  }

  private drive(u: Unit, dt: number) {
    // engineering rig waits for its escort to form up before setting off (max 45 s)
    if (u.kind === 'engineer' && u.state === 'enroute' && this.game.time - u.dispatchedAt < 45 && this.units.some(e => e.leader === u && e.pos.distanceTo(u.pos) > 60)) return;
    const tgt = u.path[u.pi]; if (!tgt) { this.arrive(u); return; }
    const d = this.v.copy(tgt).sub(u.pos); d.y = 0; const dist = d.length();
    const stopShort = u.pi === u.path.length - 1 && u.state === 'enroute' ? (u.kind === 'fire' || u.kind === 'ladder' ? 22 : 14) : 0.5;
    if (dist < Math.max(2.5, stopShort)) { u.pi++; if (u.pi >= u.path.length) this.arrive(u); return; }
    const sp = Math.min(u.speed * (u.state === 'returning' ? 0.7 : 1), dist * 2) * dt;
    const wy = Math.atan2(d.x, d.z); let dy = wy - u.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); u.yaw += dy * Math.min(1, dt * 5);
    u.pos.x += Math.sin(u.yaw) * sp; u.pos.z += Math.cos(u.yaw) * sp;
    // drive on the right side of the road
    const lane = u.pi < u.path.length - 1 ? 2.8 : 0; u.model.root.position.set(u.pos.x - Math.cos(u.yaw) * lane, 0.1, u.pos.z + Math.sin(u.yaw) * lane);
    u.model.root.rotation.y = u.yaw;
  }

  private arrive(u: Unit) {
    const g = this.game; if (u.leader) { u.path = []; u.pi = 0; return; }
    if (u.state === 'returning') { u.state = 'idle'; u.inc = undefined; if (u.retire) this.dispose(u); return; }
    if (u.state === 'transport') { // deliver patients to hospital
      const h = u.home; h.occupied = Math.min(h.beds ?? 0, (h.occupied ?? 0) + u.carrying); this.stats.transported += u.carrying; u.carrying = 0;
      g.events.emit('patientsDelivered', h); u.state = 'idle'; u.inc = undefined; if (u.retire) this.dispose(u); return;
    }
    u.state = 'onscene'; u.workT = 0;
    if (u.inc) { this.stats.responses++; this.stats.responseSum += g.time - u.dispatchedAt; }
    if ((u.kind === 'fire' || u.kind === 'ladder' || u.kind === 'police' || u.kind === 'engineer' || u.kind === 'utility' || u.kind === 'dot' || u.kind === 'ems') && !u.crew) { u.crew = this.crewGroup(u.kind === 'police' ? 0x1c2a44 : u.kind === 'engineer' || u.kind === 'utility' || u.kind === 'dot' ? 0xff8a10 : u.kind === 'ems' ? 0x2a8a4a : 0xc8a64a); g.scene.add(u.crew); }
    if (u.crew) { u.crew.position.copy(u.pos).add(new THREE.Vector3(Math.cos(u.yaw) * 3.5, 0.1, -Math.sin(u.yaw) * 3.5)); u.crew.rotation.y = u.yaw; }
  }
  private crewGroup(color: number) {
    const k = new Kit(); const mat = std({ color, roughness: 0.7 });
    for (let i = 0; i < 3; i++) { k.cyl(0.2, 0.18, 1.1, mat, i * 1.1 - 1.1, 1.0, i % 2, 0, 0, 0, 6); k.sphere(0.16, MAT.offwhite, i * 1.1 - 1.1, 1.75, i % 2, 1, 1, 1, 6); }
    return k.build();
  }

  private work(u: Unit, dt: number) {
    const g = this.game; const inc = u.inc; u.workT += dt;
    if (!inc) { this.goHome(u); return; }
    if (inc.type === 'manual') { this.workManual(u, inc, dt); return; }
    if (u.kind === 'engineer') { this.workEngineer(u, inc, dt); return; }
    switch (u.kind) {
      case 'fire': case 'ladder': {
        const f = inc.fireId ? g.fx.fireById(inc.fireId) : undefined;
        if (!f) { this.release(u); return; }
        // triage: don't camp on one fire (gas-fed or over-crewed) while other fires burn unattended
        if (u.workT > 20 && Math.floor(u.workT) % 10 === 0 && Math.floor(u.workT - dt) % 10 !== 0) {
          const gasFed = f.gas && g.infra.gasPressure > 0.15; const crowded = inc.units.length > this.fireNeed(f);
          const unattended = this.incidents.filter(i => !i.done && i.type === 'fire' && i !== inc && i.units.length === 0 && i.fireId && g.fx.fireById(i.fireId)).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos))[0];
          if (unattended && (gasFed || crowded || u.workT > 70)) { inc.units = inc.units.filter(x => x !== u); this.dispatch(u, unattended); return; } }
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
      case 'utility': { const f = inc.facility; if (!f) { this.release(u); return; } f.repairing = true; f.tripped = 0; if (Math.random() < dt * 2) g.fx.sparks(f.pos.clone().setY(4), 4, 6, true); if (f.hp >= f.maxHp * 0.95) { f.repairing = false; f.tripped = 0; this.release(u); g.events.emit('facilityRepaired', f); } break; }
    }
  }
  /** Manually dispatched unit: does its job on whatever is near the point, then stands by until recalled. */
  private workManual(u: Unit, inc: Incident, dt: number) {
    const g = this.game; const p = inc.pos;
    switch (u.kind) {
      case 'fire': case 'ladder': { const f = g.fx.fires.filter(x => x.pos.distanceTo(u.pos) < 130).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos))[0]; if (f) this.spray(u, f); break; }
      case 'ems': if (u.workT > 12) { u.workT = 0; const n = g.peds.evacuate(p, 110, 4); if (n) { u.carrying = n; const h = g.infra.byKind('hospital').filter(h => g.infra.online(h)).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos))[0] ?? u.home; u.home = h; inc.units = inc.units.filter(x => x !== u); inc.done = true; u.inc = undefined; u.state = 'transport'; u.path = this.route(u.pos, h.pos.clone().setY(0).add(new THREE.Vector3(0, 0, h.d * 0.38))); u.pi = 0; } } break;
      case 'dot': { const { edge, dist } = g.roads.nearestEdge(p.x, p.z); if (dist < 50 && edge.blocked > 0) { edge.blocked -= dt / 18; if (Math.random() < dt * 3) g.fx.dustCloud(g.roads.edgePoint(edge, 0.5).setY(1), 8, 1); if (edge.blocked <= 0 && !this.manualClosed.has(edge.id) && this.closures.has(edge.id)) this.removeBarriers(edge); } break; }
      case 'utility': case 'engineer': { const f = g.infra.list.filter(x => x.pos.distanceTo(p) < 260).sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0]; if (f && f.hp < f.maxHp) { f.hp = Math.min(f.maxHp, f.hp + f.maxHp * (u.kind === 'engineer' ? 0.03 : 0.015) * dt); f.tripped = 0; if (Math.random() < dt * 2) g.fx.sparks(f.pos.clone().setY(4), 4, 6, true); } break; }
    }
    if (u.workT > 240 && u.kind !== 'fire' && u.kind !== 'ladder') this.release(u);
  }
  /** Engineering rig on site: fast repairs, re-energises substations, recommissions gas tanks and lines. */
  private workEngineer(u: Unit, inc: Incident, dt: number) {
    const g = this.game; const f = inc.facility; if (!f) { this.release(u); return; }
    f.hp = Math.min(f.maxHp, f.hp + f.maxHp * 0.035 * dt); f.tripped = 0; f.repairing = true;
    if (f.hp > f.maxHp * 0.6) for (const t of f.tanks) if (!t.alive) { t.alive = true; t.hp = 80; }
    if (Math.random() < dt * 3) g.fx.sparks(f.pos.clone().add(new THREE.Vector3(rand(-f.w, f.w) * 0.2, rand(2, 8), rand(-f.d, f.d) * 0.2)), 5, 7, f.kind === 'substation' || f.kind === 'powerplant');
    if (f.hp >= f.maxHp * 0.98) { f.repairing = false; inc.done = true; g.events.emit('facilityRepaired', f); g.ui.toast(`🛠 Engineers restored ${f.name}`, 'good'); this.release(u); }
  }
  private release(u: Unit) { if (u.inc) { u.inc.units = u.inc.units.filter(x => x !== u); if (!u.inc.units.length && (u.inc.type === 'road' || u.inc.type === 'reopen' || u.inc.type === 'repair' || u.inc.type === 'fire')) u.inc.done = true; } u.inc = undefined; if (u.retire || !this.chain(u)) this.goHome(u); }
  private goHome(u: Unit) { u.inc = undefined; u.state = 'returning'; u.path = this.route(u.pos, u.home.pos.clone().setY(0).add(new THREE.Vector3(0, 0, u.home.d * 0.38))); u.pi = 0; }

  get activeIncidents() { return this.incidents.filter(i => !i.done); }
  get avgResponse() { return this.stats.responses ? this.stats.responseSum / this.stats.responses : 0; }
  unitsBusy(kind: ServiceKind) { const all = this.units.filter(u => u.kind === kind); return [all.filter(u => u.state !== 'idle').length, all.length]; }
}
