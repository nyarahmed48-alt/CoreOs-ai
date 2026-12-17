import * as THREE from 'three';
import { predictTrajectory, type BallState, type TrajectorySample } from '../physics/BallPhysics';
import type { MatchWorld } from './MatchWorld';

const PATH_POINTS = 90;

/**
 * Visual shooting aids:
 *  - aim reticle on the goal mouth where the shot is directed
 *  - predicted flight line (real physics incl. curl/dip) while charging,
 *    coloured green in the sweet spot and red when over-hit
 *  - a fading trail behind the ball after every strike, tinted by spin
 */
export class ShotGuide {
  private readonly reticle: THREE.Group;
  private readonly path: THREE.Line;
  private readonly pathPos = new Float32Array(PATH_POINTS * 3);
  private readonly pathMat: THREE.LineDashedMaterial;
  private readonly trail: THREE.Line;
  private readonly trailPos: Float32Array;
  private readonly trailCol: Float32Array;
  private readonly trailMax = 160;
  private trailCount = 0;
  private trailAge = 99;
  private trailTint = new THREE.Color();
  private samples: TrajectorySample[] = [];
  private state: BallState = { p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3() };

  constructor(private readonly world: MatchWorld) {
    // reticle: outer ring, inner dot, crosshair ticks — drawn on top, glowing
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff35c).multiplyScalar(2.2), toneMapped: false, transparent: true, depthTest: false, side: THREE.DoubleSide });
    this.reticle = new THREE.Group();
    this.reticle.add(new THREE.Mesh(new THREE.RingGeometry(0.3, 0.38, 40), mat));
    this.reticle.add(new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), mat));
    for (let i = 0; i < 4; i++) {
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.18), mat);
      const a = (i / 4) * Math.PI * 2;
      tick.position.set(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0);
      tick.rotation.z = a + Math.PI / 2;
      this.reticle.add(tick);
    }
    this.reticle.renderOrder = 20;
    this.reticle.visible = false;
    world.scene.add(this.reticle);

    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.pathPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.pathMat = new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.45, gapSize: 0.3, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
    this.path = new THREE.Line(pg, this.pathMat);
    this.path.frustumCulled = false;
    this.path.renderOrder = 19;
    this.path.visible = false;
    world.scene.add(this.path);

    this.trailPos = new Float32Array(this.trailMax * 3);
    this.trailCol = new Float32Array(this.trailMax * 3);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(this.trailCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    world.scene.add(this.trail);

    world.events.on('kick', (e) => {
      if (e.speed < 14 && !e.isShot) return;
      this.trailCount = 0;
      this.trailAge = 0;
      // tint: white for little spin, cyan for curl, orange for knuckle-level spin
      const t = Math.min(1, e.spinRpm / 650);
      this.trailTint.setRGB(1 - t * 0.8, 1, 1).multiplyScalar(1.6);
      if (e.isShot && e.spinRpm < 40) this.trailTint.setRGB(2, 1.1, 0.4);
    });
  }

  /** Show the aim + predicted path for a shot being charged (null hides). */
  showAim(aim: THREE.Vector3 | null, v: THREE.Vector3 | null, w: THREE.Vector3 | null, power: number, goalX: number): void {
    if (!aim || !v || !w) {
      this.reticle.visible = false;
      this.path.visible = false;
      return;
    }
    this.reticle.visible = true;
    this.reticle.position.set(goalX - Math.sign(goalX) * 0.05, aim.y, aim.z);
    this.reticle.rotation.set(0, Math.PI / 2, 0);
    const pulse = 1 + Math.sin(performance.now() * 0.012) * 0.06;
    this.reticle.scale.setScalar(pulse * (0.8 + power * 0.4));
    const col = power > 0.95 ? new THREE.Color(2.4, 0.5, 0.4) : power >= 0.45 ? new THREE.Color(0.6, 2.2, 0.8) : new THREE.Color(2.2, 2.1, 0.6);
    ((this.reticle.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.copy(col);

    this.state.p.copy(this.world.ball.p);
    this.state.v.copy(v);
    this.state.w.copy(w);
    predictTrajectory(this.state, this.world.ballEnv, [], 2.2, 1 / 40, this.samples);
    let n = 0;
    this.pathPos[0] = this.state.p.x; this.pathPos[1] = this.state.p.y; this.pathPos[2] = this.state.p.z;
    n = 1;
    for (const s of this.samples) {
      if (n >= PATH_POINTS) break;
      this.pathPos[n * 3] = s.p.x; this.pathPos[n * 3 + 1] = s.p.y; this.pathPos[n * 3 + 2] = s.p.z;
      n++;
      if ((s.p.x - goalX) * Math.sign(goalX) > 0.3) break;
    }
    const geo = this.path.geometry;
    geo.setDrawRange(0, n);
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.path.computeLineDistances();
    this.pathMat.color.copy(col).multiplyScalar(0.6);
    this.path.visible = true;
  }

  /** Per-frame trail update from the rendered ball position. */
  update(dt: number, ballPos: THREE.Vector3): void {
    this.trailAge += dt;
    if (this.trailAge > 3.2) {
      this.trail.visible = false;
      return;
    }
    if (this.trailCount < this.trailMax && this.trailAge < 2.6) {
      const i = this.trailCount++;
      this.trailPos[i * 3] = ballPos.x; this.trailPos[i * 3 + 1] = ballPos.y; this.trailPos[i * 3 + 2] = ballPos.z;
    }
    const fade = Math.max(0, 1 - this.trailAge / 3.2);
    for (let i = 0; i < this.trailCount; i++) {
      const k = (i / Math.max(1, this.trailCount - 1)) * fade;
      this.trailCol[i * 3] = this.trailTint.r * k;
      this.trailCol[i * 3 + 1] = this.trailTint.g * k;
      this.trailCol[i * 3 + 2] = this.trailTint.b * k;
    }
    const geo = this.trail.geometry;
    geo.setDrawRange(0, this.trailCount);
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.trail.visible = this.trailCount > 1;
  }

  dispose(): void {
    this.world.scene.remove(this.reticle, this.path, this.trail);
  }
}
