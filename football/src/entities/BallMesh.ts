import * as THREE from 'three';
import { PHYS } from '../config/constants';
import type { BallBody } from '../physics/BallPhysics';
import { createBallMaterial, type BallDesignId } from './BallDesigns';

/** Visual ball: high-detail sphere + soft contact shadow, interpolated from the body. */
export class BallMesh {
  readonly mesh: THREE.Mesh;
  readonly shadow: THREE.Mesh;
  design: BallDesignId;
  private mat: THREE.MeshPhysicalMaterial;

  constructor(design: BallDesignId) {
    this.design = design;
    this.mat = createBallMaterial(design);
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(PHYS.BALL_RADIUS, 64, 48), this.mat);
    this.mesh.castShadow = true;
    const sc = document.createElement('canvas');
    sc.width = sc.height = 64;
    const g = sc.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const st = new THREE.CanvasTexture(sc);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.42),
      new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 2;
  }

  setDesign(id: BallDesignId): void {
    if (id === this.design) return;
    this.design = id;
    this.mat.dispose();
    this.mat = createBallMaterial(id);
    this.mesh.material = this.mat;
  }

  addTo(parent: THREE.Object3D): void {
    parent.add(this.mesh, this.shadow);
  }

  sync(body: BallBody, alpha: number): void {
    this.mesh.position.lerpVectors(body.prevP, body.p, alpha);
    this.mesh.quaternion.slerpQuaternions(body.prevQ, body.q, alpha);
    const h = this.mesh.position.y;
    this.shadow.position.set(this.mesh.position.x, 0.012, this.mesh.position.z);
    const s = 1 + h * 0.35;
    this.shadow.scale.setScalar(s);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - h * 0.12);
  }
}
