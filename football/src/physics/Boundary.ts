import * as THREE from 'three';
import { PHYS, PITCH } from '../config/constants';
import { resolveSphereContact, type BallCollider, type ContactInfo } from './BallPhysics';

const _n = new THREE.Vector3();

/** Ad-board perimeter: keeps the ball inside the arena once it leaves play. */
export class BoundaryBoards implements BallCollider {
  readonly hx = PITCH.halfL + PITCH.runoff;
  readonly hz = PITCH.halfW + PITCH.runoff - 1;
  readonly height = 0.95;

  collideBall(p: THREE.Vector3, v: THREE.Vector3, w: THREE.Vector3, r: number): ContactInfo | null {
    if (p.y > this.height + r) return null;
    let hit = 0;
    if (p.x > this.hx - r) { p.x = this.hx - r; _n.set(-1, 0, 0); hit = resolveSphereContact(v, w, _n, PHYS.BOARD_RESTITUTION, 0.3); }
    else if (p.x < -this.hx + r) { p.x = -this.hx + r; _n.set(1, 0, 0); hit = resolveSphereContact(v, w, _n, PHYS.BOARD_RESTITUTION, 0.3); }
    if (p.z > this.hz - r) { p.z = this.hz - r; _n.set(0, 0, -1); hit = Math.max(hit, resolveSphereContact(v, w, _n, PHYS.BOARD_RESTITUTION, 0.3)); }
    else if (p.z < -this.hz + r) { p.z = -this.hz + r; _n.set(0, 0, 1); hit = Math.max(hit, resolveSphereContact(v, w, _n, PHYS.BOARD_RESTITUTION, 0.3)); }
    return hit > 1 ? { kind: 'board', speed: hit } : null;
  }
}
