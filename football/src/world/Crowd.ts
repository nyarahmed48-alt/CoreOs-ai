import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Seat {
  pos: THREE.Vector3;
  /** yaw so the spectator faces the pitch */
  yaw: number;
}

/**
 * Instanced, GPU-animated crowd. Each spectator has a phase; an `excite`
 * uniform turns idle swaying into bouncing / arm-raising when the stadium erupts.
 */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private readonly uniforms = { uTime: { value: 0 }, uExcite: { value: 0.1 }, uWave: { value: 0 } };
  private excite = 0.1;

  constructor(seats: Seat[], palette: string[], fill = 0.92) {
    const body = new THREE.BoxGeometry(0.46, 0.55, 0.3);
    body.translate(0, 0.5, 0);
    const head = new THREE.BoxGeometry(0.2, 0.22, 0.2);
    head.translate(0, 0.9, 0);
    const armL = new THREE.BoxGeometry(0.1, 0.42, 0.1);
    armL.translate(0.29, 0.55, 0);
    const armR = armL.clone();
    armR.translate(-0.58, 0, 0);
    // tag arm vertices so the shader can raise them
    const tag = (g: THREE.BufferGeometry, v: number): THREE.BufferGeometry => {
      const n = g.getAttribute('position').count;
      g.setAttribute('aArm', new THREE.Float32BufferAttribute(new Array(n).fill(v), 1));
      return g;
    };
    const geo = mergeGeometries([tag(body, 0), tag(head, 0), tag(armL, 1), tag(armR, -1)])!;

    const chosen = seats.filter(() => Math.random() < fill);
    const count = chosen.length;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: false });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uExcite = this.uniforms.uExcite;
      shader.uniforms.uWave = this.uniforms.uWave;
      shader.vertexShader = 'uniform float uTime; uniform float uExcite; uniform float uWave; attribute float aPhase; attribute float aArm;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = aPhase * 6.2831;
          float wave = smoothstep(0.85, 1.0, sin(uWave - aPhase * 3.0));
          float bounce = max(0.0, sin(uTime * (5.0 + aPhase * 3.0) + ph)) * (0.03 + uExcite * 0.32);
          transformed.y += bounce + wave * 0.35;
          transformed.x += sin(uTime * 0.7 + ph) * 0.03;
          float raise = clamp(uExcite * 1.4 - 0.3 + wave, 0.0, 1.0) * step(0.5, abs(aArm));
          if (raise > 0.0 && position.y > 0.4) {
            float lift = (position.y - 0.34) * raise;
            transformed.y += lift * 1.4;
            transformed.x += aArm * lift * 0.25 * sin(uTime * 8.0 + ph);
          }`);
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
    const phases = new Float32Array(Math.max(1, count));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    const pal = palette.map((p) => new THREE.Color(p));
    const neutral = ['#2b2b33', '#3d3d48', '#ece8df', '#6b7280', '#1f2937', '#9ca3af'].map((p) => new THREE.Color(p));
    chosen.forEach((seat, i) => {
      q.setFromAxisAngle(up, seat.yaw);
      const sc = 0.9 + Math.random() * 0.2;
      s.set(sc, sc, sc);
      m.compose(seat.pos, q, s);
      this.mesh.setMatrixAt(i, m);
      const src = Math.random() < 0.65 ? pal[Math.floor(Math.random() * pal.length)]! : neutral[Math.floor(Math.random() * neutral.length)]!;
      c.copy(src).multiplyScalar(0.75 + Math.random() * 0.35);
      this.mesh.setColorAt(i, c);
      phases[i] = Math.random();
    });
    this.mesh.count = count;
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.frustumCulled = false;
  }

  setExcitement(x: number): void {
    this.excite = Math.max(this.excite, x);
  }

  update(dt: number, base: number): void {
    this.excite += (base - this.excite) * Math.min(1, dt * 0.5);
    this.uniforms.uTime.value += dt;
    this.uniforms.uExcite.value = this.excite;
    this.uniforms.uWave.value += dt * 1.2;
  }
}
