import * as THREE from 'three';
import { ControlApi, Registry } from './interact';
import { lampMat, M, plate, Screen } from './materials';

type Kind = 'push' | 'mushroom' | 'lever' | 'dial' | 'selector' | 'breaker';
interface Item { id: string; kind: Kind; move: THREE.Object3D; lamp?: THREE.MeshStandardMaterial; screen?: Screen; t: number; }

const G = {
  base: new THREE.CylinderGeometry(0.032, 0.034, 0.014, 20).rotateX(Math.PI / 2), cap: new THREE.CylinderGeometry(0.022, 0.022, 0.022, 20).rotateX(Math.PI / 2),
  mush: new THREE.CylinderGeometry(0.036, 0.024, 0.03, 20).rotateX(Math.PI / 2), knob: new THREE.CylinderGeometry(0.024, 0.028, 0.03, 16).rotateX(Math.PI / 2),
  tick: new THREE.BoxGeometry(0.005, 0.024, 0.034), stem: new THREE.BoxGeometry(0.018, 0.1, 0.018).translate(0, 0.05, 0), grip: new THREE.BoxGeometry(0.05, 0.03, 0.03).translate(0, 0.11, 0),
  box: new THREE.BoxGeometry(0.11, 0.17, 0.05), pilot: new THREE.CylinderGeometry(0.011, 0.011, 0.01, 12).rotateX(Math.PI / 2),
};
/** Builds physical controls that read and drive the same control table as the on-screen panels. */
export class Controls3D {
  items: Item[] = [];
  constructor(private reg: Registry, private api: ControlApi) {}

  /** Adds a control facing +z at (x, y, z) in `parent`. */
  add(parent: THREE.Object3D, id: string, kind: Kind, x: number, y: number, z: number, o: { color?: number; label?: string; show?: boolean; scale?: number; plateW?: number } = {}) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(o.scale ?? 1); parent.add(g);
    const mat = o.color !== undefined ? lampMat(o.color, 0.25) : M.black;
    if (o.color !== undefined) (mat as THREE.MeshStandardMaterial).color.setHex(o.color).multiplyScalar(0.55);
    let move: THREE.Object3D; let lamp: THREE.MeshStandardMaterial | undefined;
    if (kind === 'push') { g.add(new THREE.Mesh(G.base, M.chrome)); move = new THREE.Mesh(G.cap, mat); move.position.z = 0.014; lamp = mat as THREE.MeshStandardMaterial; }
    else if (kind === 'mushroom') { g.add(new THREE.Mesh(G.base, M.yellow)); move = new THREE.Mesh(G.mush, M.red); move.position.z = 0.03; }
    else if (kind === 'lever' || kind === 'breaker') {
      const b = new THREE.Mesh(G.box, M.graphite); b.castShadow = true; g.add(b); move = new THREE.Group(); move.add(new THREE.Mesh(G.stem, M.steelDark), new THREE.Mesh(G.grip, kind === 'breaker' ? M.red : M.yellow)); move.position.z = 0.03;
      lamp = lampMat(0x35d06a, 0); const p = new THREE.Mesh(G.pilot, lamp); p.position.set(0.038, -0.065, 0.028); g.add(p);
    } else { g.add(new THREE.Mesh(G.base, M.chrome)); move = new THREE.Group(); move.add(new THREE.Mesh(G.knob, M.black)); const t = new THREE.Mesh(G.tick, M.white); t.position.set(0, 0.012, 0); move.add(t); move.position.z = 0.02; }
    g.add(move);
    const txt = (o.label ?? this.api.label(id)).toUpperCase();
    const w = o.plateW ?? 0.13; const pl = plate(txt, w, 0.028, { px: 384 }); pl.position.set(0, kind === 'lever' || kind === 'breaker' ? -0.105 : -0.054, 0.002); g.add(pl);
    let screen: Screen | undefined;
    if (o.show) { screen = new Screen(0.1, 0.03, 192); screen.mesh.position.set(0, 0.056, 0.003); g.add(screen.mesh); }
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.08), new THREE.MeshBasicMaterial({ visible: false })); hit.position.z = 0.02; g.add(hit);
    this.reg.add(g, { label: () => { const v = this.api.get(id); return `${this.api.label(id)}${typeof v === 'boolean' ? (v ? ': on' : ': off') : `: ${v}`}`; }, press: (d) => { this.api.press(id, d); it.t = 1; }, release: () => this.api.release(id) });
    const it: Item = { id, kind, move, lamp, screen, t: 0 }; this.items.push(it); return g;
  }

  update(dt: number, power: number) {
    for (const it of this.items) {
      const v = this.api.get(it.id); it.t = Math.max(0, it.t - dt * 5);
      const on = typeof v === 'boolean' ? v : false, k = Math.min(1, dt * 14);
      if (it.kind === 'push') { it.move.position.z = 0.014 - 0.008 * it.t; if (it.lamp) it.lamp.emissiveIntensity = on ? 2.2 : 0.18 * power; }
      else if (it.kind === 'mushroom') it.move.position.z += ((on ? 0.016 : 0.03) - it.move.position.z) * k;
      else if (it.kind === 'lever' || it.kind === 'breaker') {
        const a = typeof v === 'number' ? -v * 0.9 : on ? -0.55 : 0.55 + Math.PI * (it.kind === 'breaker' ? 0.5 : 0);
        it.move.rotation.x += (a - it.move.rotation.x) * k; if (it.lamp) it.lamp.emissiveIntensity = on ? 2.4 : 0;
      } else { const n = typeof v === 'number' ? v : typeof v === 'boolean' ? (on ? 1 : 0) : String(v).length % 3; it.move.rotation.z += (-(n % 7) * 0.55 - it.move.rotation.z) * k; }
      it.screen?.text([[typeof v === 'number' ? String(+v.toFixed(2)) : String(v), '#ffd34a']], power > 0.05, true);
    }
  }
}
