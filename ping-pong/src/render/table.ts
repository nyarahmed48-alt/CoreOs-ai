import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { HALF_L, HALF_W, NET_H, NET_HALF_W, TABLE_H, TABLE_L, TABLE_THICK, TABLE_W } from '../physics/constants';
import { LEG_X, LEG_Z } from '../physics/world';
import { blobTexture, grainTexture, netTexture, tableTexture } from './textures';

/** Objects on this layer show up in the table's mirror. */
export const MIRROR_LAYER = 1;

/** Planar mirror rendered at low resolution and blurred through its mip chain. */
class Mirror {
  readonly rt: THREE.WebGLRenderTarget;
  readonly matrix = new THREE.Matrix4();
  private cam = new THREE.PerspectiveCamera();
  private clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -TABLE_H - 0.001)];
  constructor(size: number) {
    this.rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cam.layers.set(MIRROR_LAYER);
  }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera): void {
    const m = this.cam;
    cam.updateMatrixWorld();
    m.projectionMatrix.copy(cam.projectionMatrix);
    // Reflect the camera across y = TABLE_H; rows are flipped back in the lookup matrix.
    const p = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const f = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld);
    const u = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    p.y = 2 * TABLE_H - p.y; f.y = -f.y; u.y = -u.y;
    m.position.copy(p); m.up.copy(u).negate(); m.lookAt(p.clone().add(f)); m.updateMatrixWorld();
    m.matrixWorldInverse.copy(m.matrixWorld).invert();
    m.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    const prev = r.getRenderTarget(), prevClip = r.clippingPlanes, auto = r.shadowMap.autoUpdate, bg = scene.background;
    r.clippingPlanes = this.clip; r.shadowMap.autoUpdate = false; scene.background = null;
    r.setRenderTarget(this.rt); r.clear(); r.render(scene, m);
    r.setRenderTarget(prev); r.clippingPlanes = prevClip; r.shadowMap.autoUpdate = auto; scene.background = bg;
  }
}

export class TableView {
  readonly group = new THREE.Group();
  private topMat: THREE.MeshPhysicalMaterial;
  private mirror: Mirror | null = null;
  private uniforms = {
    uMirror: { value: null as THREE.Texture | null }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorK: { value: 0 },
  };
  private netGeo: THREE.PlaneGeometry;
  private tape: THREE.Mesh;
  private netRest: Float32Array;
  private net = { x: 0, amp: 0, vel: 0 };

  constructor() {
    const g = this.group;
    const grain = grainTexture(256, 96, 160); grain.repeat.set(9, 5);
    this.topMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.42, roughnessMap: grain, bumpMap: grain, bumpScale: 0.12, clearcoat: 0.35, clearcoatRoughness: 0.32, envMapIntensity: 0.55,
    });
    this.topMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec4 vMir; uniform mat4 uMirrorM;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvMir = uMirrorM * modelMatrix * vec4(position, 1.0);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vMir; uniform sampler2D uMirror; uniform float uMirrorK;')
        .replace('#include <opaque_fragment>', `
          if (uMirrorK > 0.0) {
            vec2 mu = vMir.xy / vMir.w;
            float fr = 0.05 + 0.95 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
            vec3 mc = textureLod(uMirror, mu, 1.6).rgb * 0.6 + textureLod(uMirror, mu, 3.2).rgb * 0.4;
            outgoingLight += min(mc, vec3(3.0)) * fr * uMirrorK;
          }
          #include <opaque_fragment>`);
    };
    const top = new THREE.Mesh(new THREE.PlaneGeometry(TABLE_L, TABLE_W), this.topMat);
    top.rotation.set(-Math.PI / 2, 0, Math.PI / 2); top.position.y = TABLE_H + 0.0004; top.receiveShadow = true;
    g.add(top);

    const rim = new THREE.MeshStandardMaterial({ color: 0xe9edf0, roughness: 0.5 });
    const slab = new THREE.Mesh(new RoundedBoxGeometry(TABLE_W, TABLE_THICK, TABLE_L, 2, 0.003), rim);
    slab.position.y = TABLE_H - TABLE_THICK / 2; slab.castShadow = true; g.add(slab);

    const dark = new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.45, metalness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.35, metalness: 0.9 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    };
    const railY = TABLE_H - TABLE_THICK - 0.028;
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.03, 0.056, TABLE_L - 0.12), dark, s * (HALF_W - 0.05), railY, 0);
      add(new THREE.BoxGeometry(TABLE_W - 0.1, 0.056, 0.03), dark, 0, railY, s * (HALF_L - 0.05));
      add(new THREE.BoxGeometry(LEG_X * 2, 0.04, 0.03), dark, 0, 0.2, s * LEG_Z);
      for (const x of [-1, 1]) {
        add(new RoundedBoxGeometry(0.05, TABLE_H - TABLE_THICK - 0.05, 0.05, 2, 0.008), dark, x * LEG_X, (TABLE_H - TABLE_THICK + 0.05) / 2, s * LEG_Z);
        const wheel = add(new THREE.CylinderGeometry(0.05, 0.05, 0.028, 24), dark, x * LEG_X, 0.05, s * LEG_Z); wheel.rotation.z = Math.PI / 2;
        const hub = add(new THREE.CylinderGeometry(0.022, 0.022, 0.032, 16), steel, x * LEG_X, 0.05, s * LEG_Z); hub.rotation.z = Math.PI / 2;
        // diagonal brace towards the middle
        const br = add(new THREE.CylinderGeometry(0.009, 0.009, 0.78, 10), steel, x * LEG_X, 0.44, s * (LEG_Z - 0.3)); br.rotation.x = s * 0.88;
      }
    }

    // Net: cloth, tape, posts and clamps.
    const nt = netTexture(); const cell = 0.0125;
    nt.repeat.set((NET_HALF_W * 2) / cell, NET_H / cell);
    this.netGeo = new THREE.PlaneGeometry(NET_HALF_W * 2, NET_H - 0.012, 60, 6);
    this.netRest = Float32Array.from(this.netGeo.attributes.position.array);
    const cloth = new THREE.Mesh(this.netGeo, new THREE.MeshStandardMaterial({ map: nt, transparent: true, alphaTest: 0.12, side: THREE.DoubleSide, roughness: 0.9, depthWrite: false }));
    cloth.position.y = TABLE_H + NET_H / 2 - 0.006; g.add(cloth);
    this.tape = add(new THREE.BoxGeometry(NET_HALF_W * 2, 0.014, 0.0045, 60, 1, 1), new THREE.MeshStandardMaterial({ color: 0xf6f7f5, roughness: 0.8 }), 0, TABLE_H + NET_H - 0.007, 0);
    this.tape.userData.rest = Float32Array.from((this.tape.geometry as THREE.BufferGeometry).attributes.position.array);
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.0085, 0.0085, NET_H + 0.04, 16), dark, s * NET_HALF_W, TABLE_H + NET_H / 2 - 0.018, 0);
      add(new THREE.BoxGeometry(0.16, 0.014, 0.05), dark, s * (HALF_W + 0.075), TABLE_H - 0.034, 0);
      add(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 16), steel, s * (HALF_W + 0.02), TABLE_H - 0.055, 0);
    }
    // Painted-on contact shadow under the table; real AO is added on High.
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(TABLE_W * 1.9, TABLE_L * 1.55), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.75 }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.004; g.add(blob);

    g.traverse((o) => { if (o !== top && o !== slab && o !== blob) o.layers.enable(MIRROR_LAYER); });
  }

  setColor(hex: string, aniso: number): void {
    this.topMat.map?.dispose();
    // Menu swatches show how a colour looks under the lamps; the paint itself has to be deeper than that.
    const c = new THREE.Color(hex); const hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl); c.setHSL(hsl.h, Math.min(1, hsl.s * 1.2), hsl.l * 0.66);
    const t = tableTexture(`#${c.getHexString()}`); t.anisotropy = aniso;
    this.topMat.map = t; this.topMat.needsUpdate = true;
  }

  setMirror(size: number): void {
    this.mirror?.rt.dispose();
    this.mirror = size ? new Mirror(size) : null;
    this.uniforms.uMirror.value = this.mirror?.rt.texture ?? null;
    this.uniforms.uMirrorK.value = size ? 0.75 : 0;
  }

  renderMirror(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera): void {
    if (!this.mirror) return;
    this.mirror.render(r, scene, cam);
    this.uniforms.uMirrorM.value.copy(this.mirror.matrix);
  }

  /** Ball struck the net: push the cloth where it was hit and let it swing back. */
  hitNet(x: number, dir: number, speed: number): void {
    this.net.x = x; this.net.vel += dir * Math.min(1.8, 0.25 + speed * 0.14);
  }

  update(dt: number): void {
    const n = this.net;
    if (Math.abs(n.amp) < 1e-4 && Math.abs(n.vel) < 1e-3) return;
    for (let i = 0; i < 4; i++) { n.vel += (-n.amp * 900 - n.vel * 7) * (dt / 4); n.amp += n.vel * (dt / 4); }
    const bend = (geo: THREE.BufferGeometry, rest: Float32Array, tape: boolean) => {
      const a = geo.attributes.position.array as Float32Array;
      for (let i = 0; i < a.length; i += 3) {
        const x = rest[i], d = (x - n.x) / 0.24, ends = Math.max(0, 1 - (x / NET_HALF_W) ** 8);
        const v = tape ? 0.65 : Math.max(0, Math.min(1, (rest[i + 1] + NET_H / 2) / NET_H)) ** 0.6 * (1.15 - 0.5 * ((rest[i + 1] + NET_H / 2) / NET_H));
        a[i + 2] = rest[i + 2] + n.amp * Math.exp(-d * d) * ends * v * 1.5;
      }
      geo.attributes.position.needsUpdate = true;
    };
    bend(this.netGeo, this.netRest, false);
    bend(this.tape.geometry, this.tape.userData.rest as Float32Array, true);
  }
}
