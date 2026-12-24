import * as THREE from 'three';
import { isLite } from './materials';
import type { Game } from './game';
import { clamp, damp, rand } from './rng';

export type CamMode = 'orbit' | 'chase' | 'street' | 'battery' | 'dot' | 'facility' | 'free' | 'event' | 'pilot';
export const CAM_LABELS: Record<CamMode, string> = { orbit: 'Orbital', chase: 'Wave Chase', street: 'Street', battery: 'Defence', dot: 'DOT CCTV', facility: 'Facility', free: 'Free Drone', event: 'Event', pilot: 'Pilot' };

/** Multi-mode camera rig with smooth transitions and full touch + mouse + keyboard input. */
export class CameraRig {
  mode: CamMode = 'orbit'; target = new THREE.Vector3(); yaw = 0.7; pitch = 0.62; dist = 1700; index = 0; lookYaw = 0; lookPitch = 0;
  private pos = new THREE.Vector3(); private look = new THREE.Vector3(); private blend = 1; private keys = new Set<string>();
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>(); private pinch = 0; private twist = 0; private mid = { x: 0, y: 0 };
  private freeVel = new THREE.Vector3(); private eventPos = new THREE.Vector3(); private eventOff = new THREE.Vector3();
  pip: THREE.PerspectiveCamera; label = '';
  constructor(private game: Game, private cam: THREE.PerspectiveCamera, private el: HTMLElement) {
    this.pip = new THREE.PerspectiveCamera(50, 16 / 9, 1, 60000);
    el.addEventListener('pointerdown', e => this.down(e)); window.addEventListener('pointermove', e => this.move(e)); window.addEventListener('pointerup', e => this.up(e)); window.addEventListener('pointercancel', e => this.up(e));
    el.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('keydown', e => { if ((e.target as HTMLElement).tagName === 'INPUT') return; this.keys.add(e.key.toLowerCase()); this.hotkey(e); });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    this.pos.set(2500, 1800, 2500); cam.position.copy(this.pos);
  }

  set(mode: CamMode, idx = 0) {
    if (mode === this.mode && mode !== 'event') this.index = idx === -1 ? this.index + 1 : idx; else { this.mode = mode; this.index = Math.max(0, idx); }
    this.blend = 0; this.lookYaw = 0; this.lookPitch = 0;
    if (mode === 'free') { this.yaw = Math.atan2(this.cam.position.x - this.target.x, this.cam.position.z - this.target.z) + Math.PI; this.pitch = -0.3; }
    this.game.ui.onCamera(mode);
  }
  cycle() { this.set(this.mode, -1); }
  private snapNext = false;
  /** Jump straight to the current mode's framing (no blend). */
  snap() { this.snapNext = true; }
  eventCam(p: THREE.Vector3) { this.eventPos.copy(p); const a = rand(0, Math.PI * 2); const top = Math.max(p.y, this.game.city.heightAt(p.x, p.z)); this.eventOff.set(Math.cos(a) * 420, Math.max(160, top + 120) + rand(0, 80), Math.sin(a) * 420); this.set('event'); }

  private hotkey(e: KeyboardEvent) {
    const map: Record<string, CamMode> = { '1': 'orbit', '2': 'chase', '3': 'street', '4': 'battery', '5': 'dot', '6': 'facility', '7': 'free' };
    if (map[e.key] && this.game.pilot.active) this.game.pilot.exit();
    if (map[e.key]) this.set(map[e.key], this.mode === map[e.key] ? -1 : 0);
    if (e.key === ' ' && !this.game.pilot.active) { e.preventDefault(); this.game.togglePause(); }
    if (e.key === 'Tab') { e.preventDefault(); this.cycle(); }
  }
  zoom(f: number) { if (this.mode === 'free') { this.freeVel.add(new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion).multiplyScalar((1 - f) * 600)); return; } this.dist = clamp(this.dist * f, 40, 9000); }

  private down(e: PointerEvent) { this.el.setPointerCapture?.(e.pointerId); this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() }); if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinch = Math.hypot(a.x - b.x, a.y - b.y); this.twist = Math.atan2(b.y - a.y, b.x - a.x); this.mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; } }
  private move(e: PointerEvent) {
    const p = this.pointers.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (this.pointers.size === 1) {
      const pan = e.buttons === 2 || e.shiftKey;
      if (pan && (this.mode === 'orbit' || this.mode === 'chase')) this.panBy(dx, dy);
      else if (this.mode === 'orbit' || this.mode === 'chase' || this.mode === 'event') { this.yaw -= dx * 0.005; this.pitch = clamp(this.pitch + dy * 0.004, 0.04, 1.5); }
      else if (this.mode === 'free') { this.yaw -= dx * 0.004; this.pitch = clamp(this.pitch - dy * 0.004, -1.4, 1.4); }
      else { this.lookYaw = clamp(this.lookYaw - dx * 0.004, -1.6, 1.6); this.lookPitch = clamp(this.lookPitch - dy * 0.004, -0.6, 1.2); }
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const tw = Math.atan2(b.y - a.y, b.x - a.x); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (this.pinch > 0) this.zoom(this.pinch / d); this.pinch = d;
      this.yaw += (tw - this.twist); this.twist = tw;
      if (this.mode === 'orbit') this.panBy(mid.x - this.mid.x, mid.y - this.mid.y); else if (this.mode !== 'free') this.pitch = clamp(this.pitch + (mid.y - this.mid.y) * 0.004, 0.04, 1.5);
      this.mid = mid;
    }
  }
  private up(e: PointerEvent) {
    const p = this.pointers.get(e.pointerId); this.pointers.delete(e.pointerId); this.pinch = 0;
    if (p && Math.hypot(p.x - p.sx, p.y - p.sy) < 8 && performance.now() - p.t < 350 && e.target === this.el) this.game.onTap(e.clientX, e.clientY);
  }
  private panBy(dx: number, dy: number) {
    const s = this.dist * 0.0012; const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); const r = new THREE.Vector3(f.z, 0, -f.x);
    this.target.addScaledVector(r, dx * s).addScaledVector(f, dy * s); const lim = this.game.city.half + 2500; this.target.x = clamp(this.target.x, -lim, lim); this.target.z = clamp(this.target.z, -lim, lim);
  }

  update(rdt: number) {
    const g = this.game; const cam = this.cam; let pos = this.pos, look = this.look;
    // keyboard
    const k = this.keys; const kv = new THREE.Vector3((k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0), (k.has('e') ? 1 : 0) - (k.has('q') ? 1 : 0), (k.has('s') ? 1 : 0) - (k.has('w') ? 1 : 0));
    if (this.mode === 'orbit' && kv.lengthSq() && !g.pilot.active) { this.panBy(-kv.x * 600 * rdt, -kv.z * 600 * rdt); this.dist = clamp(this.dist * (1 - kv.y * rdt), 40, 9000); }
    const label = (s: string) => { this.label = s; };
    switch (this.mode) {
      case 'orbit': case 'event': {
        if (this.mode === 'event') { this.target.lerp(this.eventPos, 1 - Math.exp(-rdt * 3)); }
        const d = this.mode === 'event' ? this.eventOff.length() : this.dist; const yaw = this.mode === 'event' ? Math.atan2(this.eventOff.x, this.eventOff.z) + this.yaw * 0.2 : this.yaw;
        const pitch = this.mode === 'event' ? Math.atan2(this.eventOff.y, Math.hypot(this.eventOff.x, this.eventOff.z)) : this.pitch;
        pos = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d).add(this.target); look = this.target.clone();
        label(this.mode === 'event' ? 'EVENT CAM' : 'ORBITAL OVERVIEW'); break;
      }
      case 'chase': {
        const list = g.threats.active.filter(t => t.t >= 0).sort((a, b) => b.def.value - a.def.value || a.id - b.id);
        const selected = g.selected && g.selected.alive ? g.selected : undefined;
        const t = selected ?? list[this.index % Math.max(1, list.length)];
        if (!t) { label('CHASE — NO ACTIVE THREATS'); pos = this.cam.position.clone(); look = this.target.clone(); break; }
        const sz = t.def.value >= 8 ? 70 : t.def.cls === 'drone' ? 22 + (t.kind === 'heavy' || t.kind === 'stealth' ? 30 : 0) : 35;
        const back = t.vel.clone().normalize().multiplyScalar(-sz * (this.dist / 1700 * 1.1 + 0.35)); const off = new THREE.Vector3(Math.sin(this.yaw) * sz * 0.6, sz * 0.4 + this.pitch * sz, Math.cos(this.yaw) * sz * 0.6);
        pos = t.pos.clone().add(back).add(off); look = t.pos.clone().addScaledVector(t.vel, 0.15); this.target.copy(t.pos).setY(0);
        label(`CHASE ▸ ${t.label} · ${t.def.name} · ${Math.round(t.pos.y)} m · ${Math.round(t.vel.length() * 3.6)} km/h`); break;
      }
      case 'street': {
        const pts = this.streetPoints(); const p = pts[this.index % pts.length]; pos = p.clone();
        const base = Math.atan2(-p.x, -p.z) + this.lookYaw; look = p.clone().add(new THREE.Vector3(Math.sin(base), Math.tan(0.35 + this.lookPitch), Math.cos(base)).multiplyScalar(100));
        label(`STREET LEVEL ${this.index % pts.length + 1}/${pts.length}`); break;
      }
      case 'battery': {
        const bs = [...g.defense.batteries]; const b = bs[this.index % bs.length]; const a = b.model.root.rotation.y + 2.3 + this.lookYaw * 0.5;
        pos = b.pos.clone().add(new THREE.Vector3(Math.sin(a) * 26, 7 + this.lookPitch * 10, Math.cos(a) * 26)); const out = new THREE.Vector3(b.pos.x, 0, b.pos.z).normalize(); look = b.target?.alive ? b.target.pos.clone() : b.pos.clone().addScaledVector(out, 400).add(new THREE.Vector3(0, 60 + this.lookPitch * 300, 0));
        if (b.kind !== 'ciws') { const it = g.defense.interceptors.find(i => i.from === b); if (it) look = it.pos.clone(); }
        label(`${b.name.toUpperCase()} · ${b.alive ? `AMMO ${Math.max(0, Math.floor(b.ammo))}/${b.maxAmmo}` : 'DESTROYED'}`); break;
      }
      case 'dot': {
        const R = g.roads; const hw = R.edges.filter(e => !R.nodes[e.a].offmap && !R.nodes[e.b].offmap && (e.highway || g.emergency.closures.has(e.id) || e.blocked > 0));
        const closedFirst = [...hw.filter(e => g.emergency.closures.has(e.id) || e.blocked > 0), ...hw.filter(e => e.highway)];
        const e = closedFirst[this.index % closedFirst.length]; const A = R.nodes[e.a], B = R.nodes[e.b];
        const mid = R.edgePoint(e, 0.5); const dir = new THREE.Vector3(B.x - A.x, 0, B.z - A.z).normalize(); const side = new THREE.Vector3(dir.z, 0, -dir.x);
        pos = mid.clone().addScaledVector(dir, -e.len * 0.42).addScaledVector(side, e.width / 2 + 0.8).setY(e.bridge ? 10 : 9); look = mid.clone().addScaledVector(dir, e.len * 0.15).addScaledVector(side, -e.width * 0.15 + this.lookYaw * 40).setY(1 + this.lookPitch * 30);
        label(`DOT CCTV ${String(e.id).padStart(3, '0')} · ${e.name}${g.emergency.closures.has(e.id) ? ' · CLOSED' : ''}${e.blocked > 0 ? ' · DEBRIS' : ''}`); break;
      }
      case 'facility': {
        const fs = g.infra.list; const f = fs[this.index % fs.length]; const a = 0.8 + this.lookYaw; const r = Math.max(f.w, f.d) * 1.1 + 60;
        pos = f.pos.clone().add(new THREE.Vector3(Math.sin(a) * r, 0, Math.cos(a) * r)); pos.y = Math.max(f.h * 1.3 + 70, g.city.heightAt(pos.x, pos.z) + 40) + this.lookPitch * 80; look = f.pos.clone();
        label(`FACILITY CAM · ${f.name.toUpperCase()} · ${Math.round(f.hp / f.maxHp * 100)}%`); break;
      }
      case 'pilot': {
        const p = g.pilot; const t = p.th; if (!t) { pos = this.cam.position.clone(); look = this.look.clone(); break; }
        const fwd = t.vel.lengthSq() > 0.01 ? t.vel.clone().normalize() : new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw)); const sz = p.handling.size;
        if (p.fpv) { pos = t.pos.clone().addScaledVector(fwd, sz * 0.5).add(new THREE.Vector3(0, sz * 0.05, 0)); look = pos.clone().addScaledVector(fwd, 100); }
        else { const flat = new THREE.Vector3(fwd.x, 0, fwd.z).normalize(); pos = t.pos.clone().addScaledVector(flat, -sz * 2.6).add(new THREE.Vector3(0, sz * 0.9, 0)); look = t.pos.clone().addScaledVector(fwd, sz * 4); }
        this.target.copy(t.pos).setY(0); this.blend = 1;
        label(`PILOT ${p.fpv ? 'FPV' : 'CHASE'} · ${t.label} · ALT ${Math.round(t.pos.y)} m · ${Math.round(t.vel.length() * 3.6)} km/h`); break;
      }
      case 'free': {
        const fwd = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)); const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
        const sp = k.has('shift') ? 400 : 120; this.freeVel.addScaledVector(fwd, -kv.z * sp * rdt * 4).addScaledVector(right, kv.x * sp * rdt * 4).y += kv.y * sp * rdt * 4;
        this.freeVel.multiplyScalar(Math.exp(-rdt * 2.5)); pos = this.cam.position.clone().addScaledVector(this.freeVel, rdt); pos.y = Math.max(pos.y, g.city.heightAt(pos.x, pos.z) + 3); look = pos.clone().add(fwd);
        this.target.copy(pos).setY(0); this.blend = 1; label(`FREE DRONE · ALT ${Math.round(pos.y)} m`); break;
      }
    }
    // smooth transition
    this.blend = Math.min(1, this.blend + rdt * 0.9); const s = this.mode === 'free' ? 1 : this.mode === 'pilot' ? 1 - Math.exp(-rdt * 14) : this.mode === 'chase' ? 1 - Math.exp(-rdt * (2 + this.blend * 18)) : 1 - Math.exp(-rdt * (1.5 + this.blend * 10));
    const sn = this.snapNext ? 1 : s; this.snapNext = false; cam.position.lerp(pos, sn); this.look.lerp(look, sn);
    if (this.mode !== 'free' && this.mode !== 'chase' && this.mode !== 'pilot') this.target.lerp(this.mode === 'orbit' ? this.target : look.clone().setY(0), 0.05);
    cam.position.y = Math.max(cam.position.y, 2);
    if (this.mode !== 'street' && this.mode !== 'free' && this.mode !== 'dot' && this.mode !== 'battery' && this.mode !== 'pilot') cam.position.y = Math.max(cam.position.y, g.city.heightAt(cam.position.x, cam.position.z) + 12); // never clip into buildings
    // shake from nearby shockwaves
    const sh = g.fx.shake; cam.lookAt(this.look.clone().add(new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(sh * 2.5)));
    const fovT = this.mode === 'street' ? 68 : this.mode === 'dot' ? 55 : this.mode === 'chase' ? 58 : 50;
    // upright screens: widen the vertical view so the sideways view does not shrink to a slit
    const minH = Math.tan(20 * Math.PI / 180); const fovA = cam.aspect < 1 ? clamp(2 * Math.atan(minH / cam.aspect) * 180 / Math.PI, fovT, 78) : fovT;
    // light mode has a plain depth buffer: push the near plane out as the camera climbs so distant roads don't flicker
    if (isLite()) cam.near = this.mode === 'pilot' ? (g.pilot.fpv ? 1 : clamp((cam.position.y - 30) * 0.03, 1, 4)) : clamp((cam.position.y - 40) * 0.03, 0.8, 14);
    cam.fov = damp(cam.fov, fovA, 3, rdt); cam.updateProjectionMatrix();
    // picture-in-picture: chase the most dangerous threat
    const top = g.threats.active.filter(t => t.t >= 0).sort((a, b) => b.def.value - a.def.value)[0];
    if (top) { const sz = top.def.value >= 8 ? 80 : 30; this.pip.position.copy(top.pos).addScaledVector(top.vel.clone().normalize(), -sz * 1.5).add(new THREE.Vector3(0, sz * 0.4, 0)); this.pip.lookAt(top.pos); }
  }

  private sp?: THREE.Vector3[];
  private streetPoints() {
    if (this.sp) return this.sp; const g = this.game; const R = g.roads; const pts: THREE.Vector3[] = [];
    const center = R.nodes.filter(n => !n.offmap).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 8);
    for (const n of center) pts.push(new THREE.Vector3(n.x + 6, 1.8, n.z + 6));
    for (const f of g.infra.byKind('hospital').concat(g.infra.byKind('fire'))) { const n = R.nodes[f.node]; pts.push(new THREE.Vector3(n.x + 5, 1.8, n.z - 5)); }
    return (this.sp = pts);
  }
  get cctv() { return this.mode === 'dot' || this.mode === 'facility'; }
}
