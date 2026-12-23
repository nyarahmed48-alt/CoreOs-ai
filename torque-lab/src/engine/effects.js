// Gas, fire, smoke, steam and drips. All of it is driven by simulated quantities.
import * as THREE from 'three';
import { V } from '../core/geo.js';
import { cut } from './skin.js';
import { CROWN, D, DECK, PLUG, TAIL, INJ, VY } from './singleParts.js';
import { SPEC, pinHeight } from './physics.js';

const RB = SPEC.bore / 2 - 0.0006, clamp = THREE.MathUtils.clamp, MAX = 220;

export class Effects {
  constructor(eng) {
    this.e = eng;
    // The charge in the cylinder: a short ray-march through the actual gas volume, with a flame ball growing from the plug.
    this.u = { uY0: { value: 0 }, uY1: { value: 0 }, uPlug: { value: V(PLUG.p[0], PLUG.p[1] - 0.004, PLUG.p[2]) }, uFlame: { value: 0 }, uHeat: { value: 0 }, uCol: { value: new THREE.Color() }, uDen: { value: 0 }, uSpark: { value: 0 }, uCam: { value: V() }, uRoof: { value: DECK + SPEC.gasket - Math.sqrt(SPEC.dome ** 2 - (SPEC.bore / 2) ** 2) } };
    const m = new THREE.ShaderMaterial({
      name: 'glass', uniforms: this.u, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; uniform float uY0,uY1,uFlame,uHeat,uDen,uSpark,uRoof; uniform vec3 uPlug,uCol,uCam;
        void main(){
          vec3 d = normalize(vP - uCam); vec3 acc = vec3(0.0); float a = 0.0, L = 0.0;
          for (int i = 0; i < 14; i++) {
            vec3 p = vP - d * (float(i) + 0.5) * 0.0064;
            if (length(p.xz) > ${RB.toFixed(4)} || p.y < uY0 || length(vec3(p.x, p.y - uRoof, p.z)) > ${SPEC.dome.toFixed(4)}) continue;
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
    this.gas = new THREE.Mesh(new THREE.CylinderGeometry(RB, RB, 1, 40, 1).translate(0, 0.5, 0), m); this.gas.renderOrder = 5; this.gas.userData.noPick = true; this.gas.raycast = () => {}; this.gas.visible = false;
    // The shader works in engine space, so bake the scale into positions each frame.
    this.base = this.gas.geometry.attributes.position.array.slice(); this.gas.frustumCulled = false; eng.core.add(this.gas);
    const sg = new THREE.SphereGeometry(0.0022, 10, 8); this.spark = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 7, 10), name: 'glass' })); this.spark.position.set(PLUG.p[0], PLUG.p[1] - 0.0030, PLUG.p[2] + 0.005); this.spark.visible = false; this.spark.raycast = () => {}; eng.core.add(this.spark);
    // Particles: one draw call for smoke, steam, spray and drips
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 4); this.size = new Float32Array(MAX);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.pu = { uK: { value: 600 } };
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({ name: 'glass', uniforms: this.pu, transparent: true, depthWrite: false,
      vertexShader: 'attribute vec4 aCol; attribute float aSize; uniform float uK; varying vec4 vC; void main(){ vC = aCol; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(220.0, aSize * uK / -p.z); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = vC.a * (1.0 - smoothstep(0.15, 1.0, d)); if (a < 0.004) discard; gl_FragColor = vec4(vC.rgb, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    this.pts.frustumCulled = false; this.pts.raycast = () => {}; this.pts.renderOrder = 6; this.pts.visible = false; eng.root.add(this.pts);
    this.live = []; this.acc = {};
  }
  emit(p) { if (this.live.length < MAX) this.live.push({ t: 0, ...p }); }
  every(key, rate, dt, fn) { this.acc[key] = Math.min(6, (this.acc[key] || 0) + rate * dt); while (this.acc[key] >= 1) { this.acc[key] -= 1; fn(); } }

  frame(dt) {
    const e = this.e, s = e.sim, on = s.turning && !e.paused, k = on || s.starter ? e.rate : e.paused && s.turning ? 0 : 1, t = dt * k, R = () => Math.random() - 0.5, load = clamp(s.p / 60e5, 0, 1); void load;
    this.gasFrame();
    // Exhaust: faint haze when healthy, blue when burning oil, black when rich, white with coolant in it
    if (on && s.hw.head && s.rpm > 60) {
      const blue = s.oilBurn, black = s.soot, white = clamp(s.hw.w.gasket ** 2 * 1.3 + (s.Tx < 340 ? 0.10 : 0), 0, 1), amt = 0.045 + blue * 0.55 + black * 0.6 + white * 0.4, sum = blue + black + white + 0.05;
      const c = [(0.15 * blue + 0.01 * black + 0.85 * white + 0.04) / sum, (0.21 * blue + 0.01 * black + 0.87 * white + 0.04) / sum, (0.36 * blue + 0.01 * black + 0.9 * white + 0.04) / sum], pipe = s.hw.exhaust, at = pipe ? TAIL : [0.085, D + 0.034, 0];
      this.every('smoke', 16 + s.rpm / 90, t, () => this.emit({ p: V(at[0] + R() * 0.01, at[1], at[2] + R() * 0.01), v: pipe ? V(R() * 0.10, 0.7 + s.rpm / 5000 + Math.random() * 0.3, R() * 0.10) : V(1.0, 0.1 + R() * 0.2, R() * 0.3), life: 2.0, s0: 0.050, s1: 0.32, c, a: Math.min(0.62, 0.02 + (amt - 0.045) * 2.2), drag: 1.3 }));
    }
    if (s.steam > 0) this.every('steam', clamp(s.steam * 4000, 4, 40), t, () => this.emit({ p: V(-0.36 + R() * 0.02, 0.215, -0.345), v: V(R() * 0.2, 0.6, R() * 0.2), life: 1.5, s0: 0.03, s1: 0.26, c: [0.9, 0.92, 0.94], a: 0.35, drag: 1.2 }));
    const drip = (key, rate, p, c) => this.every(key, rate, dt, () => this.emit({ p: V(...p), v: V(R() * 0.02, -0.05, R() * 0.02), life: 0.6, s0: 0.0075, s1: 0.0075, c, a: 0.95, g: 9.8, floor: e.table + 0.016 }));
    const oil = [0.20, 0.10, 0.02];
    if (s.oil > 0.01) { if (e.on('e-sump') && !e.on('e-drain')) drip('oil', 60, [0.108, -0.121, 0.022], oil); else if (s.hw.sump && s.hw.drain < 0.7) drip('oil', 6, [0.104, -0.126, 0.022], oil); if (s.hw.sump && s.hw.c.sump < 0.7) drip('oil2', 4, [0.07, -0.056, 0.071], oil); if (on && (!e.on('e-timing') || !e.on('e-rocker'))) drip('oil3', 10, [0.02 + R() * 0.08, e.on('e-timing') ? D + 0.08 : 0.02, 0.092], oil); }
    if (s.coolant > 0.01 && (!s.hw.hoses || !s.hw.waterPump || !s.hw.head)) drip('water', 50, !e.on('e-hoseB') || !s.hw.waterPump ? [-0.385, -0.066, -0.29] : [-0.088, D + 0.02, -0.05], [0.35, 0.62, 0.45]);
    // Fuel spray while the intake valve is open
    if (cut.on && !cut.moving && on && s.hw.injector && s.fuel > 0 && s.phi > 380 && s.phi < 470 && e.explodeNow < 0.01) this.every('fuel', 260 / Math.max(0.05, e.rate) * Math.min(1, e.rate * 4), t, () => this.emit({ p: V(INJ.p[0] + 0.004, INJ.p[1] - 0.012, 0), v: V(1.5 + R() * 0.5, -0.55 + R() * 0.5, R() * 0.4), life: 0.030, s0: 0.0022, s1: 0.0045, c: [0.85, 0.8, 0.55], a: 0.8 }));
    return this.stepParticles(dt, t);
  }
  gasFrame() {
    const e = this.e, s = e.sim, show = e.gasOn && (cut.on || cut.xray) && !cut.moving && e.explodeNow < 0.002 && s.hw.piston && s.hw.head && s.hw.liner; this.gas.visible = !!show; const a = this.e.shownPhi ?? s.phi, lit = show && s.sparkAt >= 0 && s.odo - s.sparkAt < 0.035 && s.turning; this.spark.visible = !!lit; if (!show) return;
    const y0 = pinHeight((a * Math.PI) / 180) + CROWN - 0.0010, y1 = D + 0.0132, u = this.u, pos = this.gas.geometry.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, y0 + this.base[i * 3 + 1] * (y1 - y0)); pos.needsUpdate = true;
    e.core.updateMatrixWorld(); u.uCam.value.copy(e.shop.camera.position); e.core.worldToLocal(u.uCam.value); u.uY0.value = y0; u.uY1.value = y1;
    // Flame radius from the fraction burned: a ball of that share of the volume
    const heat = clamp((s.T - 900) / 1500, 0, 1), dense = clamp(s.p / 9e5, 0.16, 1), m = s.ma + s.mf + s.mb, burnt = m > 0 ? s.mb / m : 0; u.uFlame.value = s.burn ? 0.004 + 0.062 * Math.cbrt(s.mfb) : heat > 0.02 && burnt > 0.5 ? 0.2 : 0; u.uHeat.value = heat * (s.burn ? 1 : clamp((s.p - 1.5e5) / 12e5, 0.05, 1));
    u.uCol.value.setRGB(0.25 + 0.30 * burnt, 0.55 - 0.18 * burnt, 0.95 - 0.60 * burnt).multiplyScalar(0.55); u.uDen.value = 0.012 + 0.055 * dense; u.uSpark.value = lit ? 1 : 0;
  }
  stepParticles(dt, t) {
    const L = this.live; if (!L.length) { if (this.pts.visible) { this.pts.visible = false; return true; } return false; }
    this.live = L.filter((p) => { const h = p.g ? dt : t; p.t += h; if (p.t > p.life) return false; if (p.g) p.v.y -= p.g * h; if (p.drag) p.v.multiplyScalar(Math.exp(-p.drag * h)); p.p.addScaledVector(p.v, h); return !(p.floor !== undefined && p.p.y < p.floor); });
    this.live.forEach((p, i) => { const k = p.t / p.life; this.pos.set([p.p.x, p.p.y, p.p.z], i * 3); this.size[i] = p.s0 + (p.s1 - p.s0) * k; this.col.set([...p.c, p.a * (p.drag ? (1 - k) * Math.min(1, k * 8 + 0.25) : 1)], i * 4); });
    const g = this.pts.geometry; g.setDrawRange(0, this.live.length); for (const n of ['position', 'aCol', 'aSize']) g.attributes[n].needsUpdate = true; this.pts.visible = this.live.length > 0; return true;
  }
  size0(h, fov) { this.pu.uK.value = h / (2 * Math.tan((fov * Math.PI) / 360)); }
}
void VY;
