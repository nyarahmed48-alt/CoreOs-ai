// Gas and fire inside a cylinder, and particles for smoke, steam, spray and drips. All driven by simulated quantities.
import * as THREE from 'three';
import { V } from '../core/geo.js';

const clamp = THREE.MathUtils.clamp, MAX = 220;

// Smoke, steam, spray, sparks and drips: one draw call.
export class Particles {
  constructor(parent) {
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 4); this.size = new Float32Array(MAX);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.pu = { uK: { value: 600 } };
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({ name: 'glass', uniforms: this.pu, transparent: true, depthWrite: false,
      vertexShader: 'attribute vec4 aCol; attribute float aSize; uniform float uK; varying vec4 vC; void main(){ vC = aCol; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(220.0, aSize * uK / -p.z); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = vC.a * (1.0 - smoothstep(0.15, 1.0, d)); if (a < 0.004) discard; gl_FragColor = vec4(vC.rgb, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    this.pts.frustumCulled = false; this.pts.raycast = () => {}; this.pts.renderOrder = 6; this.pts.visible = false; parent.add(this.pts);
    this.live = []; this.acc = {};
  }
  emit(p) { if (this.live.length < MAX) this.live.push({ t: 0, ...p }); }
  every(key, rate, dt, fn) { this.acc[key] = Math.min(6, (this.acc[key] || 0) + rate * dt); while (this.acc[key] >= 1) { this.acc[key] -= 1; fn(); } }
  stepParticles(dt, t) {
    const L = this.live; if (!L.length) { if (this.pts.visible) { this.pts.visible = false; return true; } return false; }
    this.live = L.filter((p) => { const h = p.g ? dt : t; p.t += h; if (p.t > p.life) return false; if (p.g) p.v.y -= p.g * h; if (p.drag) p.v.multiplyScalar(Math.exp(-p.drag * h)); p.p.addScaledVector(p.v, h); return !(p.floor !== undefined && p.p.y < p.floor); });
    this.live.forEach((p, i) => { const k = p.t / p.life; this.pos.set([p.p.x, p.p.y, p.p.z], i * 3); this.size[i] = p.s0 + (p.s1 - p.s0) * k; this.col.set([...p.c, p.a * (p.drag ? (1 - k) * Math.min(1, k * 8 + 0.25) : 1)], i * 4); });
    const g = this.pts.geometry; g.setDrawRange(0, this.live.length); for (const n of ['position', 'aCol', 'aSize']) g.attributes[n].needsUpdate = true; this.pts.visible = this.live.length > 0; return true;
  }
  size0(h, fov) { this.pu.uK.value = h / (2 * Math.tan((fov * Math.PI) / 360)); }
}

// The charge in one cylinder: a short ray-march through the actual gas volume, with a flame ball growing from the plug.
// o: { rb bore radius, dome radius, roof height of the dome centre, y1 top of the chamber, crown of the piston above its pin, plug, spark, pin(angle) }
export class Gas {
  constructor(eng, o, parent) {
    this.e = eng; this.o = o; this.parent = parent; const RB = o.rb;
    this.u = { uY0: { value: 0 }, uY1: { value: 0 }, uPlug: { value: V(...o.plug) }, uFlame: { value: 0 }, uHeat: { value: 0 }, uCol: { value: new THREE.Color() }, uDen: { value: 0 }, uSpark: { value: 0 }, uCam: { value: V() }, uRoof: { value: o.roof } };
    const m = new THREE.ShaderMaterial({
      name: 'glass', uniforms: this.u, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; uniform float uY0,uY1,uFlame,uHeat,uDen,uSpark,uRoof; uniform vec3 uPlug,uCol,uCam;
        void main(){
          vec3 d = normalize(vP - uCam); vec3 acc = vec3(0.0); float a = 0.0, L = 0.0;
          for (int i = 0; i < 14; i++) {
            vec3 p = vP - d * (float(i) + 0.5) * 0.0064;
            if (length(p.xz) > ${RB.toFixed(4)} || p.y < uY0 || length(vec3(p.x, p.y - uRoof, p.z)) > ${o.dome.toFixed(4)}) continue;
            float r = distance(p, uPlug), f = 1.0 - smoothstep(uFlame - 0.010, uFlame + 0.002, r), edge = exp(-pow((r - uFlame) / 0.005, 2.0)) * step(0.002, uFlame);
            vec3 hot = mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.42, 0.08), uHeat);
            acc += (1.0 - a) * (uCol * uDen * (1.0 - f) + hot * (f * uHeat * 0.24 + edge * uHeat * 0.55));
            a += (1.0 - a) * (uDen * (1.0 - f) + f * uHeat * 0.16);
          }
          acc += vec3(0.65, 0.8, 1.0) * uSpark * 6.0 * exp(-distance(vP, uPlug) * 160.0);
          gl_FragColor = vec4(acc, min(a, 0.9));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(RB, RB, 1, 40, 1).translate(0, 0.5, 0), m); this.mesh.renderOrder = 5; this.mesh.userData.noPick = true; this.mesh.raycast = () => {}; this.mesh.visible = false;
    // The shader works in engine space, so bake the scale into positions each frame.
    this.base = this.mesh.geometry.attributes.position.array.slice(); this.mesh.frustumCulled = false; parent.add(this.mesh);
    const sg = new THREE.SphereGeometry(0.0022, 10, 8); this.spark = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 7, 10), name: 'glass' })); this.spark.position.set(...o.spark); this.spark.visible = false; this.spark.raycast = () => {}; parent.add(this.spark);
  }
  // phi is this cylinder's own crank angle; c holds its gas; odo counts turns, so a spark is seen for a moment only.
  update(show, phi, c, odo, turning) {
    this.mesh.visible = !!show; const lit = show && this.o.arc !== false && c.sparkAt >= 0 && odo - c.sparkAt < 0.035 && turning; this.spark.visible = !!lit; if (!show) return;
    const y0 = this.o.pin((phi * Math.PI) / 180) + this.o.crown - 0.0010, y1 = this.o.y1, u = this.u, pos = this.mesh.geometry.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, y0 + this.base[i * 3 + 1] * (y1 - y0)); pos.needsUpdate = true;
    this.parent.updateWorldMatrix(true, false); u.uCam.value.copy(this.e.shop.camera.position); this.parent.worldToLocal(u.uCam.value); u.uY0.value = y0; u.uY1.value = y1;
    // Flame radius from the fraction burned: a ball of that share of the volume
    const heat = clamp((c.T - 900) / 1500, 0, 1), dense = clamp(c.p / 9e5, 0.16, 1), m = c.ma + c.mf + c.mb, burnt = m > 0 ? c.mb / m : 0; u.uFlame.value = c.burn ? 0.004 + 0.062 * Math.cbrt(c.mfb) : heat > 0.02 && burnt > 0.5 ? 0.2 : 0; u.uHeat.value = heat * (c.burn ? 1 : clamp((c.p - 1.5e5) / 12e5, 0.05, 1));
    u.uCol.value.setRGB(0.25 + 0.30 * burnt, 0.55 - 0.18 * burnt, 0.95 - 0.60 * burnt).multiplyScalar(0.55); u.uDen.value = 0.012 + 0.055 * dense; u.uSpark.value = lit ? 1 : 0;
  }
}

export class Effects extends Particles {
  constructor(eng, o) { super(eng.root); this.e = eng; this.o = o; this.view = new Gas(eng, { pin: eng.sim.G.pinHeight, ...o }, eng.core); this.gas = this.view.mesh; this.spark = this.view.spark; this.u = this.view.u; }
  get inside() { const e = this.e, cut = e.cut; return e.gasOn && (cut.on || cut.xray) && !cut.moving && e.explodeNow < 0.002; }
  frame(dt) {
    const e = this.e, s = e.sim, on = s.turning && !e.paused, t = dt * (on || s.starter ? e.rate : e.paused && s.turning ? 0 : 1);
    this.gasFrame(); this.flow(on, t, dt); return this.stepParticles(dt, t);
  }
  flow() {}
  gasFrame() { const e = this.e, s = e.sim, h = s.hw; this.view.update(this.inside && h.piston && h.head && h.liner, e.shownPhi ?? s.phi, s, s.odo, s.turning); }
}
