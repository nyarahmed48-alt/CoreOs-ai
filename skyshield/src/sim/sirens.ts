import * as THREE from 'three';
import { std } from '../core/materials';
import type { Game } from '../core/game';
import { Kit, MAT, EMIT } from '../models/kit';

export type SirenState = 'STANDBY' | 'INCOMING' | 'ALLCLEAR' | 'TEST';

/** City alert system: siren towers with beacons, highway variable-message signs, PA broadcasts. */
export class Sirens {
  state: SirenState = 'STANDBY'; towers: THREE.Vector3[] = []; private beacons: THREE.Mesh[] = []; private vms: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; text: string }[] = [];
  private t = 0; private beaconRed = std({ color: 0x220000, emissive: 0xff2010, emissiveIntensity: 5 });
  constructor(private game: Game) {}
  build() {
    const c = this.game.city; const H = c.half * 0.55;
    for (const [x, z] of [[0, 0], [-H, -H], [H, -H], [-H, H], [H, H]]) {
      const p = new THREE.Vector3(x + c.P * 0.5, 0, z + c.P * 0.5); const k = new Kit(); k.cyl(0.35, 0.45, 28, MAT.steel, 0, 14, 0, 0, 0, 0, 8);
      for (let i = 0; i < 4; i++) k.cone(1.3, 2.4, MAT.offwhite, Math.cos(i * 1.57) * 1.3, 27, Math.sin(i * 1.57) * 1.3, 0, 0, Math.PI / 2, 10);
      const g = k.build(); g.children.forEach(m => m.rotation.set(0, 0, 0));
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), EMIT.amber); b.position.y = 29.5; g.add(b); this.beacons.push(b);
      g.position.copy(p); this.game.scene.add(g); this.towers.push(p.clone().setY(27));
    }
    // overhead variable-message signs on highway edges
    const R = this.game.roads; const hw = R.edges.filter(e => e.highway && !R.nodes[e.a].offmap && !R.nodes[e.b].offmap);
    for (let i = 0; i < Math.min(5, hw.length); i++) {
      const e = hw[Math.floor(i * hw.length / 5)]; const A = R.nodes[e.a], B = R.nodes[e.b]; const ang = Math.atan2(B.x - A.x, B.z - A.z); const p = R.edgePoint(e, 0.35);
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96; const ctx = cv.getContext('2d')!; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const g = new THREE.Group(); const k = new Kit(); k.box(0.5, 8, 0.5, MAT.steel, -e.width / 2 - 1, 4, 0); k.box(0.5, 8, 0.5, MAT.steel, e.width / 2 + 1, 4, 0); k.box(e.width + 2.5, 0.6, 0.6, MAT.steel, 0, 8, 0); g.add(k.build());
      for (const s of [1, -1]) { const board = new THREE.Mesh(new THREE.PlaneGeometry(12, 2.25), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); board.position.set(0, 9.6, 0.35 * s); board.rotation.y = s > 0 ? 0 : Math.PI; g.add(board); }
      g.position.copy(p); g.rotation.y = ang + Math.PI / 2; this.game.scene.add(g); this.vms.push({ ctx, tex, text: '' });
    }
    this.setVMS('DRIVE SAFELY');
  }
  setVMS(text: string, color = '#ffb020') {
    for (const v of this.vms) { if (v.text === text) continue; v.text = text; const c = v.ctx; c.fillStyle = '#050505'; c.fillRect(0, 0, 512, 96); c.fillStyle = color; c.font = 'bold 40px monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 256, 50); v.tex.needsUpdate = true; }
  }
  set(s: SirenState) {
    this.state = s; this.t = 0; this.game.audio.setSiren(s);
    if (s === 'INCOMING') { this.game.peds.alert(); this.setVMS('AIR RAID — SEEK SHELTER', '#ff3020'); this.game.audio.speak('Air raid warning. Incoming threats detected. Seek shelter immediately.'); }
    if (s === 'ALLCLEAR') { this.game.peds.allClear(); this.setVMS('ALL CLEAR', '#40ff60'); this.game.audio.speak('All clear. The air raid warning has ended.'); }
    if (s === 'TEST') { this.setVMS('SIREN TEST', '#ffb020'); this.game.audio.speak('This is a test of the city alert system.'); }
    this.game.events.emit('siren', s);
  }
  update(dt: number) {
    this.t += dt; const on = Math.sin(this.t * (this.state === 'INCOMING' ? 8 : 3)) > 0; const active = this.state === 'INCOMING' || this.state === 'TEST';
    for (const b of this.beacons) { b.visible = active ? on : this.state === 'ALLCLEAR' ? true : on && Math.sin(this.t) > 0.9; b.material = this.state === 'INCOMING' ? this.beaconRed : EMIT.amber; }
    if (this.state === 'STANDBY' && this.game.emergency.closures.size) this.setVMS('ROAD CLOSED — DETOUR');
    if (this.state === 'ALLCLEAR' && this.t > 30) this.state = 'STANDBY';
  }
}
