import * as THREE from 'three';
import { PITCH, type PitchCondition } from '../config/constants';
import { fbm2D, valueNoise2D } from '../core/math';

export type MowPattern = 'stripes' | 'checker' | 'diagonal';

const EXT_X = PITCH.halfL + 9;
const EXT_Z = PITCH.halfW + 8;
const PX_PER_M = 14;

/**
 * Procedural pitch: high-res painted turf (mowing stripes, chalk lines,
 * goal-mouth / centre wear), tiled micro-normal for blade detail, a sheen
 * term for the specular turf look, dynamic skid marks, and an instanced grass
 * blade field that follows the action.
 */
export class Pitch {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshPhysicalMaterial;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private dirty = false;
  private dirtyTimer = 0;
  private grass: THREE.InstancedMesh;
  private grassUniforms = { uTime: { value: 0 }, uCenter: { value: new THREE.Vector2() }, uWind: { value: 0.3 } };
  private readonly grassCenter = new THREE.Vector2(9999, 9999);

  constructor(pattern: MowPattern, condition: PitchCondition, private readonly training = false) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(EXT_X * 2 * PX_PER_M);
    this.canvas.height = Math.round(EXT_Z * 2 * PX_PER_M);
    this.ctx = this.canvas.getContext('2d')!;
    this.paint(pattern, condition);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 16;

    const detail = this.makeDetailNormal();
    const wet = condition === 'wet';
    this.material = new THREE.MeshPhysicalMaterial({
      map: this.texture,
      normalMap: detail,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: wet ? 0.42 : condition === 'heavy' ? 0.95 : 0.86,
      metalness: 0,
      sheen: 0.7,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(wet ? 0x7fae6a : 0x9ccc72),
      clearcoat: wet ? 0.35 : 0,
      clearcoatRoughness: 0.32,
      envMapIntensity: wet ? 1.1 : 0.55,
    });
    // detail normal tiles densely (per-map UV transform) while the colour map spans the ground
    detail.repeat.set((EXT_X * 2) / 1.6, (EXT_Z * 2) / 1.6);

    const geo = new THREE.PlaneGeometry(EXT_X * 2, EXT_Z * 2, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.receiveShadow = true;
    this.group.add(mesh);

    // outer ground (beyond painted area)
    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: training ? 0x3f6b2a : 0x2b3a25, roughness: 0.95 }),
    );
    outer.position.y = -0.02;
    outer.receiveShadow = true;
    this.group.add(outer);

    this.grass = this.makeGrass(condition);
    this.group.add(this.grass);
  }

  private paint(pattern: MowPattern, condition: PitchCondition): void {
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const toPx = (x: number, z: number): [number, number] => [(x + EXT_X) * PX_PER_M, (z + EXT_Z) * PX_PER_M];
    const heavy = condition === 'heavy';
    const baseA = heavy ? [72, 104, 46] : [62, 128, 52];
    const baseB = heavy ? [84, 112, 52] : [78, 148, 62];

    const img = g.createImageData(W, H);
    const d = img.data;
    for (let py = 0; py < H; py++) {
      const z = py / PX_PER_M - EXT_Z;
      for (let px = 0; px < W; px++) {
        const x = px / PX_PER_M - EXT_X;
        let band = 0;
        if (pattern === 'stripes') band = Math.floor((x + PITCH.halfL) / 5.25) % 2;
        else if (pattern === 'checker') band = (Math.floor((x + PITCH.halfL) / 5.25) + Math.floor((z + PITCH.halfW) / 6.8)) % 2;
        else band = Math.floor((x + z + 200) / 6) % 2;
        const nB = fbm2D(x * 0.35, z * 0.35, 3, 4);
        const nF = valueNoise2D(px * 0.9, py * 0.9, 9);
        let r = band ? baseB[0]! : baseA[0]!, gg = band ? baseB[1]! : baseA[1]!, b = band ? baseB[2]! : baseA[2]!;
        const k = 0.82 + nB * 0.3 + (nF - 0.5) * 0.12;
        r *= k; gg *= k; b *= k;
        // wear: goalmouths, penalty spots, centre
        let wear = 0;
        for (const sx of [-1, 1]) {
          const gx = sx * (PITCH.halfL - 4), dx = (x - gx) / 4.5, dz = z / 3.2;
          wear = Math.max(wear, Math.exp(-(dx * dx + dz * dz)) * 0.85);
          const px2 = sx * (PITCH.halfL - PITCH.penaltySpot);
          wear = Math.max(wear, Math.exp(-(((x - px2) / 1.3) ** 2 + (z / 1.3) ** 2)) * 0.6);
          // linesman runs along touchlines
        }
        wear = Math.max(wear, Math.exp(-((x / 3.5) ** 2 + (z / 2.5) ** 2)) * 0.45);
        wear *= 0.6 + fbm2D(x * 0.8, z * 0.8, 3, 21) * 0.8;
        if (this.training) wear *= 0.6;
        const soil = heavy ? [92, 70, 44] : [118, 98, 62];
        r = r * (1 - wear) + soil[0]! * wear;
        gg = gg * (1 - wear) + soil[1]! * wear;
        b = b * (1 - wear) + soil[2]! * wear;
        // outside pitch slightly darker
        if (Math.abs(x) > PITCH.halfL + 0.06 || Math.abs(z) > PITCH.halfW + 0.06) { r *= 0.86; gg *= 0.88; b *= 0.86; }
        const o = (py * W + px) * 4;
        d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);

    // chalk markings
    g.strokeStyle = 'rgba(244,246,240,0.92)';
    g.lineWidth = PITCH.lineWidth * PX_PER_M;
    g.lineCap = 'butt';
    const line = (x0: number, z0: number, x1: number, z1: number): void => {
      const [a, b] = toPx(x0, z0), [c, e] = toPx(x1, z1);
      g.beginPath(); g.moveTo(a, b); g.lineTo(c, e); g.stroke();
    };
    const rect = (x0: number, z0: number, x1: number, z1: number): void => {
      line(x0, z0, x1, z0); line(x1, z0, x1, z1); line(x1, z1, x0, z1); line(x0, z1, x0, z0);
    };
    const arc = (cx: number, cz: number, r: number, a0: number, a1: number): void => {
      const [a, b] = toPx(cx, cz);
      g.beginPath(); g.arc(a, b, r * PX_PER_M, a0, a1); g.stroke();
    };
    const L = PITCH.halfL, Wd = PITCH.halfW;
    rect(-L, -Wd, L, Wd);
    line(0, -Wd, 0, Wd);
    arc(0, 0, PITCH.centerCircle, 0, Math.PI * 2);
    for (const s of [-1, 1]) {
      rect(s * L, -PITCH.boxHalfW, s * (L - PITCH.boxDepth), PITCH.boxHalfW);
      rect(s * L, -PITCH.sixHalfW, s * (L - PITCH.sixDepth), PITCH.sixHalfW);
      const spot = s * (L - PITCH.penaltySpot);
      const ang = Math.acos((PITCH.boxDepth - PITCH.penaltySpot) / PITCH.centerCircle);
      if (s > 0) arc(spot, 0, PITCH.centerCircle, Math.PI - ang, Math.PI + ang);
      else arc(spot, 0, PITCH.centerCircle, -ang, ang);
      for (const z of [-Wd, Wd]) {
        const c = Math.atan2(-Math.sign(z), -s);
        arc(s * L, z, 1, c - Math.PI / 4, c + Math.PI / 4);
      }
      const [sx, sy] = toPx(spot, 0);
      g.fillStyle = 'rgba(244,246,240,0.95)';
      g.beginPath(); g.arc(sx, sy, 0.15 * PX_PER_M, 0, Math.PI * 2); g.fill();
    }
    const [cx, cy] = toPx(0, 0);
    g.beginPath(); g.arc(cx, cy, 0.15 * PX_PER_M, 0, Math.PI * 2); g.fill();
  }

  private makeDetailNormal(): THREE.CanvasTexture {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    const img = g.createImageData(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      h[y * S + x] = valueNoise2D(x * 0.5, y * 0.12, 3) * 0.7 + valueNoise2D(x * 0.18, y * 0.9, 5) * 0.3;
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = (h[y * S + ((x + 1) % S)]! - h[y * S + ((x - 1 + S) % S)]!) * 3;
      const dy = (h[((y + 1) % S) * S + x]! - h[((y - 1 + S) % S) * S + x]!) * 3;
      const l = Math.hypot(dx, dy, 1);
      const o = (y * S + x) * 4;
      img.data[o] = (-dx / l * 0.5 + 0.5) * 255;
      img.data[o + 1] = (dy / l * 0.5 + 0.5) * 255;
      img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  }

  private makeGrass(condition: PitchCondition): THREE.InstancedMesh {
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.008, 0, 0, 0.008, 0, 0, 0, 0.06, 0], 3));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    blade.computeBoundingSphere();
    const count = 46000;
    const mat = new THREE.MeshLambertMaterial({ color: condition === 'heavy' ? 0x6a8a45 : 0x6cae52, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.grassUniforms.uTime;
      shader.uniforms.uCenter = this.grassUniforms.uCenter;
      shader.uniforms.uWind = this.grassUniforms.uWind;
      shader.vertexShader = 'uniform float uTime; uniform vec2 uCenter; uniform float uWind;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 ip = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
         float sway = sin(uTime*2.1 + ip.x*0.7 + ip.z*0.5) * uWind * position.y * 0.6;
         transformed.x += sway;
         float dist = length(ip.xz + uCenter);
         transformed.y *= smoothstep(15.5, 11.0, dist);`,
      );
      // blades are double-sided: keep the up-facing normal on both faces so backs aren't black
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize( vNormal );');
    };
    const mesh = new THREE.InstancedMesh(blade, mat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(Math.random()) * 16;
      const a = Math.random() * Math.PI * 2;
      p.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI);
      const sc = 0.6 + Math.random() * 0.8;
      s.set(1, sc, 1);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Grass field follows a focus point snapped to a 2 m grid so blades don't swim. */
  update(dt: number, focus: THREE.Vector3, wind: number): void {
    this.grassUniforms.uTime.value += dt;
    this.grassUniforms.uWind.value = 0.25 + wind * 0.08;
    const sx = Math.round(focus.x / 2) * 2, sz = Math.round(focus.z / 2) * 2;
    if (sx !== this.grassCenter.x || sz !== this.grassCenter.y) {
      this.grassCenter.set(sx, sz);
      this.grass.position.set(sx, 0, sz);
      // the blade fade circle is computed in instance space relative to the mesh origin
      this.grassUniforms.uCenter.value.set(0, 0);
    }
    if (this.dirty) {
      this.dirtyTimer += dt;
      if (this.dirtyTimer > 0.25) {
        this.texture.needsUpdate = true;
        this.dirty = false;
        this.dirtyTimer = 0;
      }
    }
  }

  /** Paint a dynamic skid / slide-tackle mark. */
  addSkid(x: number, z: number, dx: number, dz: number, length: number, intensity = 0.5): void {
    const g = this.ctx;
    const px = (x + EXT_X) * PX_PER_M, pz = (z + EXT_Z) * PX_PER_M;
    const len = Math.hypot(dx, dz) || 1;
    g.save();
    g.translate(px, pz);
    g.rotate(Math.atan2(dz / len, dx / len));
    const grad = g.createLinearGradient(0, 0, length * PX_PER_M, 0);
    grad.addColorStop(0, `rgba(96,78,48,${0.1 * intensity})`);
    grad.addColorStop(0.3, `rgba(96,78,48,${0.55 * intensity})`);
    grad.addColorStop(1, `rgba(96,78,48,${0.15 * intensity})`);
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse((length * PX_PER_M) / 2, 0, (length * PX_PER_M) / 2, 0.22 * PX_PER_M, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    this.dirty = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
}
