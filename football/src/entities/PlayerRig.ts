import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../core/math';
import type { KitColors } from './Kits';

export type HairStyle = 'short' | 'buzz' | 'afro' | 'long' | 'mohawk' | 'bald' | 'bun' | 'curly';

export interface RigAppearance {
  kit: KitColors;
  shirtFront: THREE.Texture;
  shirtBack: THREE.Texture;
  skin: string;
  hair: HairStyle;
  hairColor: string;
  boots: string;
  height: number;
  gloves: string | null;
}

export type PoseMode =
  | 'locomotion' | 'jockey' | 'kick' | 'slide' | 'tackle' | 'header' | 'dive' | 'gkReady' | 'gkHold'
  | 'throw' | 'celebrate' | 'fallen' | 'stumble' | 'skill' | 'wallJump' | 'smother' | 'kneeSlide';

export interface PoseInput {
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  phase: number;
  /** roll lean into turns (+ = lean right) */
  lean: number;
  /** forward pitch of torso */
  pitch: number;
  mode: PoseMode;
  /** 0..1 progress through the current action */
  t: number;
  /** kicking foot / dive side: +1 = right */
  side: number;
  footTarget: THREE.Vector3 | null;
  footWeight: number;
  handTarget: THREE.Vector3 | null;
  bodyYaw: number;
  jump: number;
  loft: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _fwd = new THREE.Vector3();

/** Apply a world-space rotation delta to an object, keeping hierarchy valid. */
function rotateWorld(o: THREE.Object3D, delta: THREE.Quaternion, weight: number): void {
  o.getWorldQuaternion(_q);
  _q2.copy(delta).multiply(_q);
  o.parent!.getWorldQuaternion(_pq);
  _pq.invert().multiply(_q2);
  if (weight >= 0.999) o.quaternion.copy(_pq);
  else o.quaternion.slerp(_pq, weight);
  o.updateMatrixWorld(true);
}

/**
 * Analytic two-bone IK (hip→knee→ankle or shoulder→elbow→wrist) with a pole
 * vector controlling the bend plane.
 */
export function solveTwoBoneIK(
  upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D,
  target: THREE.Vector3, pole: THREE.Vector3, weight: number,
): void {
  if (weight <= 0.001) return;
  upper.getWorldPosition(_a);
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  const lab = _a.distanceTo(_b);
  const lbc = _b.distanceTo(_c);
  _v1.subVectors(target, _a);
  const lat = clamp(_v1.length(), 0.05, lab + lbc - 0.002);
  _v1.normalize();
  _v2.subVectors(pole, _a);
  _v2.addScaledVector(_v1, -_v2.dot(_v1));
  if (_v2.lengthSq() < 1e-6) _v2.set(0, 0, 1);
  _v2.normalize();
  const cosA = clamp((lab * lab + lat * lat - lbc * lbc) / (2 * lab * lat), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _knee.copy(_a).addScaledVector(_v1, lab * cosA).addScaledVector(_v2, lab * sinA);
  // rotate upper so the knee lands on _knee
  const from = _b.clone().sub(_a).normalize();
  const to = _knee.clone().sub(_a).normalize();
  const dq = new THREE.Quaternion().setFromUnitVectors(from, to);
  rotateWorld(upper, dq, weight);
  // rotate lower so the end effector reaches the target
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  const tgt = _a.clone().addScaledVector(_v1, lat);
  const from2 = _c.clone().sub(_b).normalize();
  const to2 = tgt.sub(_b).normalize();
  const dq2 = new THREE.Quaternion().setFromUnitVectors(from2, to2);
  rotateWorld(lower, dq2, weight);
}

interface Limb {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  end: THREE.Object3D;
}

/**
 * Articulated, procedurally animated humanoid. Built facing +Z; the rig's own
 * right side is −X. All poses are computed from `PoseInput` each frame, then
 * IK corrections place feet/hands exactly (ball contact, catches).
 */
export class PlayerRig {
  readonly root = new THREE.Group();
  readonly lean = new THREE.Group();
  readonly hips = new THREE.Group();
  readonly spine = new THREE.Group();
  readonly chest = new THREE.Group();
  readonly neck = new THREE.Group();
  readonly legL: Limb;
  readonly legR: Limb;
  readonly armL: Limb;
  readonly armR: Limb;
  /** bones recorded by the replay system (root first) */
  readonly bones: THREE.Object3D[];
  readonly marker: THREE.Mesh;
  readonly scale: number;
  private readonly hipHeight: number;
  private breathe = Math.random() * 10;
  private readonly materials: THREE.Material[] = [];

  constructor(app: RigAppearance) {
    const k = app.height / 1.8;
    this.scale = k;
    const mat = (c: string, rough = 0.72): THREE.MeshStandardMaterial => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough });
      this.materials.push(m);
      return m;
    };
    const skin = mat(app.skin, 0.6);
    const shirt = mat(app.kit.shirt, 0.75);
    const sleeve = mat(app.kit.secondary === app.kit.shirt ? app.kit.shirt : app.kit.shirt, 0.75);
    const shorts = mat(app.kit.shorts, 0.7);
    const socks = mat(app.kit.socks, 0.8);
    const boots = mat(app.boots, 0.35);
    const hairM = mat(app.hairColor, 0.85);
    const gloves = app.gloves ? mat(app.gloves, 0.6) : skin;
    const front = new THREE.MeshStandardMaterial({ map: app.shirtFront, roughness: 0.75 });
    const back = new THREE.MeshStandardMaterial({ map: app.shirtBack, roughness: 0.75 });
    this.materials.push(front, back);

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      parent.add(mesh);
      return mesh;
    };

    const thighL = 0.44 * k, shinL = 0.43 * k, footH = 0.07 * k;
    this.hipHeight = thighL + shinL + footH + 0.02;

    this.root.add(this.lean);
    this.lean.add(this.hips);
    this.hips.position.y = this.hipHeight;
    add(this.hips, new THREE.BoxGeometry(0.32 * k, 0.17 * k, 0.21 * k), shorts, 0, 0.02 * k, 0);

    // torso
    this.hips.add(this.spine);
    this.spine.position.y = 0.08 * k;
    add(this.spine, new THREE.BoxGeometry(0.36 * k, 0.32 * k, 0.21 * k), shirt, 0, 0.17 * k, 0);
    this.spine.add(this.chest);
    this.chest.position.y = 0.3 * k;
    add(this.chest, new THREE.BoxGeometry(0.42 * k, 0.34 * k, 0.24 * k), [shirt, shirt, shirt, shirt, front, back], 0, 0.02 * k, 0);
    const shoulderGeo = new THREE.SphereGeometry(0.075 * k, 12, 8);
    add(this.chest, shoulderGeo, shirt, 0.2 * k, 0.13 * k, 0);
    add(this.chest, shoulderGeo, shirt, -0.2 * k, 0.13 * k, 0);

    // head
    this.chest.add(this.neck);
    this.neck.position.y = 0.2 * k;
    add(this.neck, new THREE.CylinderGeometry(0.05 * k, 0.055 * k, 0.1 * k, 10), skin, 0, 0.02 * k, 0);
    const head = add(this.neck, new THREE.SphereGeometry(0.112 * k, 20, 14), skin, 0, 0.15 * k, 0.005);
    head.scale.set(0.92, 1.08, 1);
    add(this.neck, new THREE.BoxGeometry(0.03 * k, 0.04 * k, 0.03 * k), skin, 0, 0.14 * k, 0.11 * k); // nose
    const eyeM = mat('#1a1410', 0.4);
    add(this.neck, new THREE.SphereGeometry(0.012 * k, 6, 6), eyeM, 0.038 * k, 0.17 * k, 0.098 * k);
    add(this.neck, new THREE.SphereGeometry(0.012 * k, 6, 6), eyeM, -0.038 * k, 0.17 * k, 0.098 * k);
    this.addHair(app.hair, hairM, k);

    // arms (hanging along -Y from shoulder)
    const makeArm = (sx: number): Limb => {
      const upper = new THREE.Group();
      upper.position.set(sx * 0.21 * k, 0.13 * k, 0);
      this.chest.add(upper);
      add(upper, new THREE.CapsuleGeometry(0.052 * k, 0.2 * k, 4, 10), skin, 0, -0.15 * k, 0);
      add(upper, new THREE.CylinderGeometry(0.068 * k, 0.062 * k, 0.15 * k, 10), sleeve, 0, -0.07 * k, 0);
      const lower = new THREE.Group();
      lower.position.y = -0.29 * k;
      upper.add(lower);
      add(lower, new THREE.CapsuleGeometry(0.045 * k, 0.2 * k, 4, 10), skin, 0, -0.13 * k, 0);
      const end = new THREE.Group();
      end.position.y = -0.27 * k;
      lower.add(end);
      add(end, new THREE.SphereGeometry((app.gloves ? 0.065 : 0.048) * k, 10, 8), gloves, 0, -0.03 * k, 0);
      return { upper, lower, end };
    };
    this.armL = makeArm(1);
    this.armR = makeArm(-1);

    // legs
    const makeLeg = (sx: number): Limb => {
      const upper = new THREE.Group();
      upper.position.set(sx * 0.1 * k, -0.04 * k, 0);
      this.hips.add(upper);
      add(upper, new THREE.CapsuleGeometry(0.074 * k, thighL - 0.12 * k, 4, 10), skin, 0, -thighL / 2, 0);
      add(upper, new THREE.CylinderGeometry(0.098 * k, 0.09 * k, 0.22 * k, 10), shorts, 0, -0.08 * k, 0);
      const lower = new THREE.Group();
      lower.position.y = -thighL;
      upper.add(lower);
      add(lower, new THREE.CapsuleGeometry(0.062 * k, shinL - 0.12 * k, 4, 10), socks, 0, -shinL / 2, 0);
      const end = new THREE.Group();
      end.position.y = -shinL;
      lower.add(end);
      add(end, new THREE.BoxGeometry(0.1 * k, footH, 0.26 * k), boots, 0, -footH / 2, 0.06 * k);
      return { upper, lower, end };
    };
    this.legL = makeLeg(1);
    this.legR = makeLeg(-1);

    // control marker (ring under feet)
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.55, 40),
      new THREE.MeshBasicMaterial({ color: 0xfff35c, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.03;
    this.marker.visible = false;
    this.root.add(this.marker);

    this.bones = [
      this.root, this.lean, this.hips, this.spine, this.chest, this.neck,
      this.legL.upper, this.legL.lower, this.legL.end, this.legR.upper, this.legR.lower, this.legR.end,
      this.armL.upper, this.armL.lower, this.armL.end, this.armR.upper, this.armR.lower, this.armR.end,
    ];
  }

  private addHair(style: HairStyle, m: THREE.Material, k: number): void {
    const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): void => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x * k, y * k, z * k);
      mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true;
      this.neck.add(mesh);
    };
    const cap = new THREE.SphereGeometry(0.118 * k, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    switch (style) {
      case 'short': add(cap, 0, 0.16, -0.008, 0.95, 1.05, 1.02); break;
      case 'buzz': add(new THREE.SphereGeometry(0.114 * k, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), 0, 0.155, 0, 0.93, 1.06, 1.0); break;
      case 'afro': add(new THREE.SphereGeometry(0.16 * k, 16, 12), 0, 0.22, -0.02, 1, 0.9, 1); break;
      case 'curly': add(new THREE.SphereGeometry(0.135 * k, 14, 10), 0, 0.2, -0.01, 1, 0.8, 1); break;
      case 'long':
        add(cap, 0, 0.16, -0.008, 0.98, 1.08, 1.05);
        add(new THREE.BoxGeometry(0.2 * k, 0.22 * k, 0.07 * k), 0, 0.08, -0.08);
        break;
      case 'mohawk':
        add(new THREE.BoxGeometry(0.04 * k, 0.07 * k, 0.22 * k), 0, 0.27, -0.01);
        break;
      case 'bun':
        add(cap, 0, 0.16, -0.008, 0.95, 1.04, 1.02);
        add(new THREE.SphereGeometry(0.05 * k, 10, 8), 0, 0.25, -0.1);
        break;
      case 'bald':
      default:
        break;
    }
  }

  setMarker(visible: boolean, color = 0xfff35c): void {
    this.marker.visible = visible;
    (this.marker.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  /** World position of a foot (side +1 = right). */
  footWorld(side: number, out: THREE.Vector3): THREE.Vector3 {
    return (side > 0 ? this.legR.end : this.legL.end).getWorldPosition(out);
  }

  handWorld(side: number, out: THREE.Vector3): THREE.Vector3 {
    return (side > 0 ? this.armR.end : this.armL.end).getWorldPosition(out);
  }

  private resetPose(): void {
    for (const b of this.bones) if (b !== this.root) b.rotation.set(0, 0, 0);
    this.lean.position.set(0, 0, 0);
    this.hips.position.set(0, this.hipHeight, 0);
  }

  pose(p: PoseInput, dt: number): void {
    this.resetPose();
    this.breathe += dt;
    this.root.position.copy(p.pos);
    this.root.position.y = 0;
    this.root.rotation.set(0, p.yaw + p.bodyYaw, 0);

    const sf = clamp(p.speed / 8.5, 0, 1.15);
    const ph = p.phase;
    const L = this.legL, R = this.legR, AL = this.armL, AR = this.armR;
    const jump = p.jump;

    // --- base locomotion ---
    const stride = 0.12 + 0.62 * sf;
    const swingL = Math.sin(ph), swingR = Math.sin(ph + Math.PI);
    L.upper.rotation.x = -swingL * stride;
    R.upper.rotation.x = -swingR * stride;
    const kneeAmp = 0.25 + 1.25 * sf;
    L.lower.rotation.x = 0.08 + kneeAmp * Math.max(0, Math.sin(ph + 1.9)) ** 1.5;
    R.lower.rotation.x = 0.08 + kneeAmp * Math.max(0, Math.sin(ph + Math.PI + 1.9)) ** 1.5;
    L.end.rotation.x = -L.upper.rotation.x * 0.25 - L.lower.rotation.x * 0.3;
    R.end.rotation.x = -R.upper.rotation.x * 0.25 - R.lower.rotation.x * 0.3;
    const armAmp = 0.15 + 0.75 * sf;
    AL.upper.rotation.set(swingL * armAmp, 0, 0.1 + sf * 0.06);
    AR.upper.rotation.set(swingR * armAmp, 0, -0.1 - sf * 0.06);
    AL.lower.rotation.x = -0.35 - 0.9 * sf;
    AR.lower.rotation.x = -0.35 - 0.9 * sf;
    this.spine.rotation.x = p.pitch;
    this.spine.rotation.y = -swingL * 0.12 * sf;
    this.chest.rotation.y = swingL * 0.1 * sf;
    this.hips.position.y = this.hipHeight - 0.03 * sf + Math.abs(Math.sin(ph)) * 0.05 * sf + Math.sin(this.breathe * 1.6) * 0.004;
    this.lean.rotation.z = p.lean;
    this.neck.rotation.x = -p.pitch * 0.6;

    let footIK: { limb: Limb; target: THREE.Vector3; w: number } | null = null;
    let handIK = false;

    switch (p.mode) {
      case 'locomotion':
      case 'skill':
        break;
      case 'jockey': {
        const s = Math.sin(ph) * 0.25;
        this.hips.position.y = this.hipHeight - 0.13;
        L.upper.rotation.x = -0.5 + s; R.upper.rotation.x = -0.5 - s;
        L.lower.rotation.x = 0.85; R.lower.rotation.x = 0.85;
        L.upper.rotation.z = 0.18; R.upper.rotation.z = -0.18;
        L.end.rotation.x = -0.3; R.end.rotation.x = -0.3;
        this.spine.rotation.x = 0.32;
        AL.upper.rotation.set(-0.2, 0, 0.55); AR.upper.rotation.set(-0.2, 0, -0.55);
        AL.lower.rotation.x = -0.5; AR.lower.rotation.x = -0.5;
        break;
      }
      case 'kick': {
        const kick = p.side > 0 ? R : L;
        const plant = p.side > 0 ? L : R;
        const t = p.t;
        const tc = 0.55;
        let thigh: number, knee: number;
        if (t < tc) {
          const u = smoothstep(0, tc, t);
          thigh = lerp(0, 0.85, u);
          knee = lerp(0.2, 1.55, u);
        } else if (t < 0.72) {
          const u = smoothstep(tc - 0.05, 0.72, t);
          thigh = lerp(0.85, -1.15 - p.loft * 0.35, u);
          knee = lerp(1.55, 0.08, u);
        } else {
          const u = smoothstep(0.72, 1, t);
          thigh = lerp(-1.15 - p.loft * 0.35, -0.3, u);
          knee = lerp(0.08, 0.4, u);
        }
        kick.upper.rotation.set(thigh, 0, p.side * -0.05);
        kick.lower.rotation.x = knee;
        kick.end.rotation.x = 0.4;
        plant.upper.rotation.set(-0.25, 0, 0);
        plant.lower.rotation.x = 0.4;
        this.hips.position.y = this.hipHeight - 0.05;
        this.spine.rotation.x = 0.1 - p.loft * 0.25 + (t > tc ? 0.1 : 0);
        this.spine.rotation.y = p.side * lerp(0.35, -0.3, smoothstep(0.3, 0.75, t));
        const armOut = 0.5 + 0.6 * Math.sin(Math.min(1, t) * Math.PI);
        (p.side > 0 ? AL : AR).upper.rotation.set(-0.3, 0, p.side * armOut);
        (p.side > 0 ? AR : AL).upper.rotation.set(0.4, 0, -p.side * 0.5);
        if (p.footTarget) {
          const w = clamp(1 - Math.abs(t - tc) / 0.14, 0, 1) * p.footWeight;
          footIK = { limb: kick, target: p.footTarget, w };
        }
        break;
      }
      case 'tackle': {
        const t = p.t;
        const stab = Math.sin(clamp(t / 0.6, 0, 1) * Math.PI);
        const leg = p.side > 0 ? R : L;
        leg.upper.rotation.set(-1.0 * stab, 0, -p.side * 0.25 * stab);
        leg.lower.rotation.x = 0.15;
        (p.side > 0 ? L : R).lower.rotation.x = 0.6;
        this.hips.position.y = this.hipHeight - 0.15 * stab;
        this.spine.rotation.x = 0.35;
        if (p.footTarget) footIK = { limb: leg, target: p.footTarget, w: stab * 0.8 };
        break;
      }
      case 'slide': {
        const t = clamp(p.t, 0, 1);
        const down = smoothstep(0, 0.2, t) * (1 - smoothstep(0.75, 1, t));
        this.hips.position.y = lerp(this.hipHeight, 0.28, down);
        this.lean.rotation.x = -0.35 * down;
        this.spine.rotation.x = -0.45 * down;
        const lead = p.side > 0 ? R : L, tuck = p.side > 0 ? L : R;
        lead.upper.rotation.set(-1.45 * down, 0, 0);
        lead.lower.rotation.x = 0.05;
        tuck.upper.rotation.set(-0.2 * down, 0, 0.3 * p.side * down);
        tuck.lower.rotation.x = 1.8 * down;
        (p.side > 0 ? AR : AL).upper.rotation.set(0.6 * down, 0, -p.side * 0.9 * down);
        (p.side > 0 ? AL : AR).upper.rotation.set(-0.6 * down, 0, p.side * 0.4 * down);
        break;
      }
      case 'header': {
        const t = p.t;
        L.upper.rotation.x = -0.3; R.upper.rotation.x = 0.2;
        L.lower.rotation.x = 0.9; R.lower.rotation.x = 0.7;
        this.spine.rotation.x = lerp(-0.35, 0.45, smoothstep(0.35, 0.6, t));
        this.neck.rotation.x = lerp(-0.4, 0.4, smoothstep(0.4, 0.6, t));
        AL.upper.rotation.set(-0.8, 0, 0.9); AR.upper.rotation.set(-0.8, 0, -0.9);
        break;
      }
      case 'wallJump': {
        L.upper.rotation.x = 0.05; R.upper.rotation.x = 0.05;
        L.lower.rotation.x = 0.3 * (1 - jump * 2); R.lower.rotation.x = 0.3 * (1 - jump * 2);
        AL.upper.rotation.set(-0.15, 0, 0.12); AR.upper.rotation.set(-0.15, 0, -0.12);
        AL.lower.rotation.x = -1.9; AR.lower.rotation.x = -1.9;
        this.spine.rotation.x = 0.05;
        break;
      }
      case 'gkReady': {
        this.hips.position.y = this.hipHeight - 0.16;
        L.upper.rotation.set(-0.45, 0, 0.25); R.upper.rotation.set(-0.45, 0, -0.25);
        L.lower.rotation.x = 0.9; R.lower.rotation.x = 0.9;
        L.end.rotation.x = -0.4; R.end.rotation.x = -0.4;
        this.spine.rotation.x = 0.38;
        this.neck.rotation.x = -0.35;
        AL.upper.rotation.set(-0.75, 0, 0.55); AR.upper.rotation.set(-0.75, 0, -0.55);
        AL.lower.rotation.x = -0.5; AR.lower.rotation.x = -0.5;
        if (p.speed > 0.4) {
          const s = Math.sin(ph * 1.4) * 0.2;
          L.upper.rotation.z = 0.25 + s; R.upper.rotation.z = -0.25 + s;
        }
        break;
      }
      case 'dive': {
        const t = clamp(p.t, 0, 1);
        const air = smoothstep(0, 0.35, t);
        const land = smoothstep(0.75, 1, t);
        // roll the whole body sideways (rig right = -X → +z rotation leans right)
        this.lean.rotation.z = p.side * (1.35 * air);
        this.lean.position.x = -p.side * 0.25 * air;
        this.hips.position.y = lerp(this.hipHeight - 0.15, this.hipHeight * 0.75, air) - land * 0.25;
        AL.upper.rotation.set(-0.3, 0, 2.7 * air);
        AR.upper.rotation.set(-0.3, 0, -2.7 * air);
        AL.lower.rotation.x = -0.15; AR.lower.rotation.x = -0.15;
        L.upper.rotation.set(0.1, 0, 0.15 * air); R.upper.rotation.set(0.1, 0, -0.15 * air);
        L.lower.rotation.x = 0.35; R.lower.rotation.x = 0.35;
        this.spine.rotation.x = 0.1;
        handIK = p.handTarget !== null;
        break;
      }
      case 'smother': {
        const t = clamp(p.t, 0, 1);
        const down = smoothstep(0, 0.3, t);
        this.lean.rotation.z = p.side * 1.45 * down;
        this.hips.position.y = lerp(this.hipHeight - 0.1, 0.32, down);
        AL.upper.rotation.set(-0.3, 0, 2.5 * down); AR.upper.rotation.set(-0.3, 0, -2.5 * down);
        L.upper.rotation.set(0, 0, 0.5 * down); R.upper.rotation.set(0, 0, -0.5 * down);
        L.lower.rotation.x = 0.3; R.lower.rotation.x = 0.3;
        handIK = p.handTarget !== null;
        break;
      }
      case 'gkHold': {
        AL.upper.rotation.set(-0.85, 0, 0.25); AR.upper.rotation.set(-0.85, 0, -0.25);
        AL.lower.rotation.x = -1.25; AR.lower.rotation.x = -1.25;
        this.spine.rotation.x = 0.12;
        break;
      }
      case 'throw': {
        const t = clamp(p.t, 0, 1);
        const back = 1 - smoothstep(0.45, 0.7, t);
        const arm = lerp(-3.0, -1.2, smoothstep(0.45, 0.75, t));
        AL.upper.rotation.set(arm, 0, 0.15); AR.upper.rotation.set(arm, 0, -0.15);
        AL.lower.rotation.x = -1.2 * back - 0.2; AR.lower.rotation.x = -1.2 * back - 0.2;
        this.spine.rotation.x = lerp(-0.35, 0.3, smoothstep(0.45, 0.8, t));
        break;
      }
      case 'celebrate': {
        const b = Math.abs(Math.sin(this.breathe * 6));
        AL.upper.rotation.set(-0.2, 0, 2.6 + b * 0.2); AR.upper.rotation.set(-0.2, 0, -2.6 - b * 0.2);
        AL.lower.rotation.x = -0.3; AR.lower.rotation.x = -0.3;
        this.spine.rotation.x = -0.25;
        this.neck.rotation.x = -0.3;
        break;
      }
      case 'kneeSlide': {
        this.hips.position.y = 0.55;
        L.upper.rotation.x = 0.15; R.upper.rotation.x = 0.15;
        L.lower.rotation.x = 1.7; R.lower.rotation.x = 1.7;
        this.spine.rotation.x = -0.5;
        AL.upper.rotation.set(-0.3, 0, 2.3); AR.upper.rotation.set(-0.3, 0, -2.3);
        this.neck.rotation.x = -0.5;
        break;
      }
      case 'fallen': {
        const t = clamp(p.t, 0, 1);
        const f = smoothstep(0, 0.25, t) * (1 - smoothstep(0.8, 1, t));
        this.lean.rotation.x = 1.35 * f;
        this.hips.position.y = lerp(this.hipHeight, 0.22, f);
        AL.upper.rotation.set(-1.6 * f, 0, 0.5); AR.upper.rotation.set(-1.6 * f, 0, -0.5);
        break;
      }
      case 'stumble': {
        const f = Math.sin(clamp(p.t, 0, 1) * Math.PI);
        this.spine.rotation.x = p.pitch + 0.5 * f;
        AL.upper.rotation.set(-0.6 * f, 0, 0.8 * f); AR.upper.rotation.set(-0.3 * f, 0, -0.9 * f);
        break;
      }
    }

    this.hips.position.y += jump;

    if (p.mode === 'skill' && p.footTarget) {
      footIK = { limb: p.side > 0 ? R : L, target: p.footTarget, w: p.footWeight };
    }

    if (footIK || handIK) this.root.updateMatrixWorld(true);
    if (footIK && footIK.w > 0.01) {
      _fwd.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      const hip = footIK.limb.upper.getWorldPosition(new THREE.Vector3());
      const pole = hip.addScaledVector(_fwd, 1.2).setY(hip.y - 0.2);
      // aim the ankle so the foot surface (not the ankle joint) meets the target
      const target = footIK.target.clone();
      target.y += 0.05;
      solveTwoBoneIK(footIK.limb.upper, footIK.limb.lower, footIK.limb.end, target, pole, footIK.w);
    }
    if (handIK && p.handTarget) {
      _fwd.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      for (const [limb, off] of [[AL, 1], [AR, -1]] as [Limb, number][]) {
        const sh = limb.upper.getWorldPosition(new THREE.Vector3());
        const tgt = p.handTarget.clone();
        // spread hands either side of the ball
        tgt.x += Math.cos(p.yaw) * 0.1 * off;
        tgt.z -= Math.sin(p.yaw) * 0.1 * off;
        const pole = sh.clone().addScaledVector(_fwd, -0.6).setY(sh.y - 0.4);
        solveTwoBoneIK(limb.upper, limb.lower, limb.end, tgt, pole, 0.95);
      }
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
