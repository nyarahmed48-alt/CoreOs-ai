import * as THREE from 'three';
import { PHYS, PITCH } from '../config/constants';
import { closestPointOnSegment } from '../core/math';
import { resolveSphereContact, type BallCollider, type ContactInfo } from './BallPhysics';
import { GoalNet, roofY } from './GoalNet';

const _c = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Goal frame: cylindrical posts + crossbar as capsule colliders (their joints
 * behave like a torus corner), back stanchions, and the spring-mass net.
 * side = +1 for the goal at x = +52.5.
 */
export class GoalFrame implements BallCollider {
  readonly group = new THREE.Group();
  readonly net: GoalNet;
  readonly segments: [THREE.Vector3, THREE.Vector3][];
  readonly lineX: number;

  constructor(readonly side: 1 | -1) {
    this.lineX = side * PITCH.halfL;
    const x = this.lineX;
    const hw = PITCH.goalHalfW + PHYS.BALL_RADIUS * 0 + PITCH.postRadius;
    const h = PITCH.goalHeight + PITCH.postRadius;
    const pL = new THREE.Vector3(x, 0, -hw), pLt = new THREE.Vector3(x, h, -hw);
    const pR = new THREE.Vector3(x, 0, hw), pRt = new THREE.Vector3(x, h, hw);
    this.segments = [[pL, pLt], [pR, pRt], [pLt, pRt]];

    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.35 });
    const grey = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.5, metalness: 0.6 });
    const postGeo = new THREE.CylinderGeometry(PITCH.postRadius, PITCH.postRadius, h, 20);
    for (const z of [-hw, hw]) {
      const post = new THREE.Mesh(postGeo, white);
      post.position.set(x, h / 2, z);
      post.castShadow = true;
      this.group.add(post);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(PITCH.postRadius, PITCH.postRadius, hw * 2 + PITCH.postRadius * 2, 20), white);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(x, h, 0);
    bar.castShadow = true;
    this.group.add(bar);

    // back stanchions (visual only)
    const D = PITCH.goalDepth;
    const addBar = (a: THREE.Vector3, b: THREE.Vector3): void => {
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 8), grey);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      m.castShadow = true;
      this.group.add(m);
    };
    for (const z of [-PITCH.goalHalfW, PITCH.goalHalfW]) {
      const top0 = new THREE.Vector3(x, PITCH.goalHeight, z);
      const top1 = new THREE.Vector3(x + side * D, roofY(D), z);
      const bot1 = new THREE.Vector3(x + side * D, 0.02, z);
      const bot0 = new THREE.Vector3(x, 0.02, z);
      addBar(top0, top1);
      addBar(top1, bot1);
      addBar(bot0, bot1);
    }
    addBar(new THREE.Vector3(x + side * D, 0.02, -PITCH.goalHalfW), new THREE.Vector3(x + side * D, 0.02, PITCH.goalHalfW));
    addBar(new THREE.Vector3(x + side * D, roofY(D), -PITCH.goalHalfW), new THREE.Vector3(x + side * D, roofY(D), PITCH.goalHalfW));

    this.net = new GoalNet(side);
    this.group.add(this.net.object);
  }

  collideBall(p: THREE.Vector3, v: THREE.Vector3, w: THREE.Vector3, r: number, dt: number): ContactInfo | null {
    if (Math.abs(p.x - this.lineX) > 3.2) return null;
    let best: ContactInfo | null = null;
    const rr = r + PITCH.postRadius;
    for (const [a, b] of this.segments) {
      closestPointOnSegment(p, a, b, _c);
      _n.subVectors(p, _c);
      const d2 = _n.lengthSq();
      if (d2 < rr * rr && d2 > 1e-10) {
        const d = Math.sqrt(d2);
        _n.divideScalar(d);
        p.addScaledVector(_n, rr - d);
        const speed = resolveSphereContact(v, w, _n, PHYS.POST_RESTITUTION, PHYS.POST_FRICTION);
        if (speed > 0.5) best = { kind: 'post', speed };
      }
    }
    const netHit = this.net.collideBall(p, v, w, r, dt);
    return best ?? netHit;
  }

  /** True if the ball (center) fully crossed the goal line between posts and under the bar this tick. */
  crossedLine(prev: THREE.Vector3, cur: THREE.Vector3, r: number): boolean {
    const s = this.side;
    const before = s * prev.x - PITCH.halfL;
    const after = s * cur.x - PITCH.halfL;
    if (!(before <= r && after > r)) return false;
    const t = (r - before) / Math.max(1e-6, after - before);
    const z = prev.z + (cur.z - prev.z) * t;
    const y = prev.y + (cur.y - prev.y) * t;
    return Math.abs(z) < PITCH.goalHalfW && y < PITCH.goalHeight;
  }
}
