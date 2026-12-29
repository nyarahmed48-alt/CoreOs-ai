import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T, type N } from '../core/tsl';
const { Fn, Loop, If, float, vec2, vec3, vec4, uniform, mix, smoothstep, clamp, max, exp, length, pow, sin, attribute, positionLocal, positionWorld, cameraPosition, normalize, texture, texture3D, dot, screenCoordinate, fract, abs } = T;

export const STICK = 0.056, HEAD = 0.0046;
/** Height of a settled flame, metres. */
const FLAME = 0.034;

let stickGeo: THREE.BufferGeometry | null = null;
function geometry() {
  if (stickGeo) return stickGeo;
  const s = new THREE.BoxGeometry(0.0024, STICK, 0.0024, 1, 26, 1); s.translate(0, STICK / 2, 0); const h = new THREE.SphereGeometry(1, 14, 12); h.scale(0.0021, 0.0033, 0.0021); h.translate(0, STICK - 0.0004, 0);
  const mark = (g: THREE.BufferGeometry, v: number) => g.setAttribute('aHead', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)); mark(s, 0); mark(h, 1); return stickGeo = mergeGeometries([s, h])!;
}

/** One match: a stick along +y that chars from the head down, plus its own small raymarched flame and smoke thread. */
export class MatchModel {
  readonly stick: THREE.Mesh; readonly flame: THREE.Mesh; readonly tip = new THREE.Vector3();
  /** 0 fresh .. 1 burnt to the fingers */ burnt = 0; lit = 0; flare = 0; smoke = 0; private glow = 0; private lean = new THREE.Vector3(); private last = new THREE.Vector3(); private moved = false;
  private uB = uniform(0); private uGlow = uniform(0); private uPos = uniform(new THREE.Vector3()); private uLean = uniform(new THREE.Vector3()); private uLit = uniform(0); private uFlare = uniform(0); private uSmoke = uniform(0); private uT = uniform(Math.random() * 50); private uGain = uniform(1); private uAmb = uniform(new THREE.Color(0.03, 0.035, 0.05)); private uAge = uniform(0);

  constructor(noise: THREE.Data3DTexture, lut: THREE.DataTexture) {
    const m = new THREE.MeshStandardNodeMaterial(), y = positionLocal.y, h = attribute('aHead', 'float');
    const front = float(STICK).sub(this.uB.mul(STICK - 0.012)), n = texture3D(noise, positionLocal.mul(70), 0).a, d = y.sub(front).add(n.sub(0.5).mul(0.004)).toVar(), on = smoothstep(0, 0.02, this.uB);
    const grain = texture3D(noise, positionLocal.mul(vec3(260, 14, 260)), 0).a, wood = mix(vec3(0.5, 0.33, 0.17), vec3(0.74, 0.55, 0.33), grain), red = mix(vec3(0.3, 0.02, 0.012), vec3(0.5, 0.05, 0.025), n);
    const char = smoothstep(-0.0035, 0.0005, d).mul(on), brown = smoothstep(-0.009, -0.002, d).mul(on);
    m.colorNode = vec4(mix(mix(mix(wood, red, h), vec3(0.12, 0.06, 0.028), brown.mul(h.oneMinus())), vec3(0.012, 0.011, 0.011), char), 1); m.roughnessNode = float(0.86); m.metalnessNode = float(0);
    m.emissiveNode = vec3(1, 0.2, 0.03).mul(smoothstep(-0.003, 0.0005, d).mul(smoothstep(0.012, 0.001, d)).mul(n.mul(1.5).add(0.2)).add(h.mul(n).mul(0.55))).mul(this.uGlow).mul(7);
    // the burnt end shrinks and curls over
    const past = max(y.sub(front), 0).mul(on); m.positionNode = vec3(positionLocal.x.mul(char.mul(-0.35).add(1)).add(past.mul(past).mul(9)), y.sub(past.mul(past).mul(4)), positionLocal.z.mul(char.mul(-0.35).add(1)));
    this.stick = new THREE.Mesh(geometry(), m); this.stick.frustumCulled = false; this.stick.name = 'Match';

    const f = new THREE.NodeMaterial(); f.transparent = true; f.depthWrite = false; f.side = THREE.BackSide; f.blending = THREE.CustomBlending; f.blendSrc = THREE.OneFactor; f.blendDst = THREE.OneMinusSrcAlphaFactor; f.blendEquation = THREE.AddEquation; (f as any).fog = false;
    f.fragmentNode = Fn(() => {
      // units of one flame height, origin at the burning point, always upright in the world
      const ro = cameraPosition.sub(this.uPos).div(FLAME).toVar(), rd = normalize(positionWorld.sub(cameraPosition)).toVar();
      const flat = max(dot(rd.xz, rd.xz), 0.02), mid = dot(ro.xz.sub(this.uLean.xz.mul(0.3)), rd.xz).negate().div(flat).toVar(), R = 0.62, steps = 18;
      const jit = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233)).add(this.uT.mul(7.13))).mul(43758.5453)), dt = float(R * 2 / steps);
      const col = vec3(0).toVar(), tr = float(1).toVar(), t = this.uT;
      Loop(steps, ({ i }: any) => {
        const p = ro.add(rd.mul(mid.sub(R).add(float(i).add(jit).mul(dt)))).toVar(), y = p.y.add(0.13).toVar();
        const up = max(y, 0), lean = this.uLean.xz.mul(pow(up, 1.5)), n = texture3D(noise, vec3(p.x.mul(0.21), p.y.mul(0.16).sub(t.mul(0.62)), p.z.mul(0.21).add(t.mul(0.07))), 0).xyz.sub(0.5).toVar();
        const q = p.xz.sub(lean).add(n.xz.mul(up).mul(mix(0.34, 1.25, this.uFlare))).toVar(), r = length(q);
        const hgt = this.uLit.mul(mix(1, 1.45, this.uFlare)).mul(n.y.mul(0.35).add(1)).add(0.001), k = clamp(y.div(hgt), 0, 1).toVar();
        const w = pow(k, 0.42).mul(pow(float(1).sub(k), 0.78)).mul(mix(0.3, 0.55, this.uFlare)).mul(this.uLit.mul(0.6).add(0.4)).add(0.0005), e = r.div(w).toVar(), inside = smoothstep(0, 0.02, this.uLit);
        const body = smoothstep(1.05, 0.45, e).mul(smoothstep(0.1, 0.38, k)).mul(smoothstep(1, 0.86, k)), hollow = float(1).sub(smoothstep(0.62, 0.1, e).mul(smoothstep(0.5, 0.16, k)).mul(0.72));
        const K = mix(1500, 1910, smoothstep(1, 0.25, e).mul(smoothstep(1.05, 0.5, k))).add(this.uFlare.mul(260));
        const blue = smoothstep(0.55, 0.92, e).mul(smoothstep(1.25, 0.98, e)).mul(smoothstep(0.36, 0.05, k)).mul(smoothstep(0, 0.04, y));
        col.addAssign(texture(lut, vec2(K.sub(900).div(1400), 0.5)).rgb.mul(body).mul(hollow).mul(mix(17, 34, this.uFlare)).add(vec3(0.09, 0.24, 1).mul(blue).mul(1.5)).mul(inside).mul(this.uGain).mul(dt).mul(tr));
        // smoke thread: smooth near the stick, folding on itself higher up
        If(this.uSmoke.greaterThan(0.01), () => {
          const s = texture3D(noise, vec3(p.y.mul(0.085).sub(t.mul(0.16)), 0.3, t.mul(0.03)), 0).xyz.sub(0.5).mul(smoothstep(0.1, 3.2, p.y)).mul(0.95), th = p.xz.sub(this.uLean.xz.mul(up).mul(0.35)).add(s.xz), sr = length(th), wd = mix(0.03, 0.17, clamp(p.y.div(4), 0, 1)).mul(this.uFlare.mul(2.2).add(1));
          const start = smoothstep(this.uLit.mul(0.95), this.uLit.mul(1.4).add(0.12), p.y), dn = exp(sr.mul(sr).div(wd.mul(wd)).negate()).mul(start).mul(smoothstep(4.6, 2.4, p.y)).mul(smoothstep(this.uAge.mul(6), this.uAge.mul(6).sub(1), p.y)).mul(this.uSmoke).mul(float(0.075).div(wd));
          const a = float(1).sub(exp(dn.mul(dt).mul(-5))); col.addAssign(this.uAmb.mul(a).mul(tr)); tr.mulAssign(a.oneMinus());
        });
      });
      return vec4(col, tr.oneMinus());
    })();
    const g = new THREE.BoxGeometry(1.5, 5.2, 1.5); g.translate(0, 2.3, 0); g.scale(FLAME, FLAME, FLAME); this.flame = new THREE.Mesh(g, f); this.flame.frustumCulled = false; this.flame.renderOrder = 6; this.flame.name = 'Match flame'; this.flame.visible = false; void abs;
  }
  reset() { this.burnt = this.lit = this.flare = this.smoke = this.glow = 0; this.moved = false; this.uAge.value = 0; this.lean.set(0, 0, 0); }
  copyFrom(o: MatchModel) { this.burnt = o.burnt; this.lit = o.lit; this.flare = o.flare; this.smoke = o.smoke; this.glow = o.glow; this.uAge.value = o.uAge.value; this.moved = false; this.lean.copy(o.lean); this.uT.value = o.uT.value; }

  /** `burning` keeps the flame alive; the flame trails behind motion and leans with the wind. */
  update(dt: number, burning: boolean, wind: THREE.Vector3, gain: number, amb: THREE.Color) {
    this.stick.updateWorldMatrix(true, false); const f = STICK - this.burnt * (STICK - 0.012); this.tip.set(0, f, 0).applyMatrix4(this.stick.matrixWorld);
    if (!this.moved) { this.last.copy(this.tip); this.moved = true; } const v = this.tip.clone().sub(this.last).divideScalar(Math.max(dt, 1e-3)); this.last.copy(this.tip);
    const L = wind.clone().multiplyScalar(0.11).addScaledVector(v, -0.42); L.y = 0; if (L.length() > 0.85) L.setLength(0.85); this.lean.lerp(L, 1 - Math.exp(-dt * 13)); this.uLean.value.copy(this.lean);
    this.uT.value += dt * (1 + this.flare); this.flare *= Math.exp(-dt * 3.6); this.lit += ((burning ? 1 - Math.max(0, this.burnt - 0.8) * 2.2 : 0) - this.lit) * (1 - Math.exp(-dt * (burning ? 9 : 14))); this.glow += ((burning ? 0.55 : 0) - this.glow) * (1 - Math.exp(-dt * (burning ? 8 : 0.75)));
    const s = burning ? this.flare * 0.8 : this.burnt > 0 ? Math.min(1, this.glow * 3.2) : 0; this.smoke += (s - this.smoke) * (1 - Math.exp(-dt * 7)); if (burning) this.uAge.value = this.flare > 0.02 ? Math.min(2, this.uAge.value + dt * 2) : 0; else this.uAge.value = Math.min(2, this.uAge.value + dt * 0.8);
    this.uB.value = this.burnt; this.uGlow.value = this.glow; this.uPos.value.copy(this.tip); this.uLit.value = this.lit < 0.01 ? 0 : this.lit; this.uFlare.value = this.flare; this.uSmoke.value = this.smoke; this.uGain.value = gain; this.uAmb.value.copy(amb).multiplyScalar(0.8);
    if (this.lit > 0.05) this.uAmb.value.r += 0.12 * this.lit, this.uAmb.value.g += 0.06 * this.lit; this.flame.position.copy(this.tip); this.flame.visible = this.stick.visible && (this.lit > 0.01 || this.smoke > 0.012);
  }
}

/** Printed matchbox: label, striking strips, open tray. */
export function matchbox(): THREE.Group {
  const W = 0.08, H = 0.046, D = 0.019, g = new THREE.Group(), paint = (w: number, h: number, f: (c: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')!; f(x); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.82 }); };
  const speck = (c: CanvasRenderingContext2D, n: number, a: string[]) => { for (let i = 0; i < n; i++) { c.fillStyle = a[i % a.length]; c.fillRect(Math.random() * c.canvas.width, Math.random() * c.canvas.height, 1 + Math.random() * 2, 1 + Math.random() * 1.5); } };
  const label = paint(800, 460, (c) => {
    c.fillStyle = '#b3271c'; c.fillRect(0, 0, 800, 460); c.strokeStyle = '#ecd9ad'; c.lineWidth = 7; c.strokeRect(22, 22, 756, 416); c.lineWidth = 2.5; c.strokeRect(36, 36, 728, 388);
    c.fillStyle = '#ecd9ad'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = "800 190px 'Anybody Variable', sans-serif"; c.fillText('BURN', 400, 212, 640); c.font = "500 43px 'Barlow', sans-serif"; c.fillText('KITCHEN MATCHES', 400, 332); c.fillStyle = '#17130f'; c.fillRect(330, 82, 140, 5); c.fillRect(330, 370, 140, 5);
    speck(c, 1500, ['rgba(255,235,200,.10)', 'rgba(20,8,4,.13)']); c.strokeStyle = 'rgba(245,225,190,.5)'; c.lineWidth = 5; c.strokeRect(0, 0, 800, 460);
  });
  const strike = paint(640, 150, (c) => { c.fillStyle = '#35201b'; c.fillRect(0, 0, 640, 150); speck(c, 5200, ['#4b2f27', '#241411', '#5d3b30']); c.strokeStyle = 'rgba(196,160,128,.35)'; for (let i = 0; i < 16; i++) { c.lineWidth = 1 + Math.random() * 2; c.beginPath(); const y = Math.random() * 150; c.moveTo(Math.random() * 300, y); c.lineTo(320 + Math.random() * 300, y + Math.random() * 14 - 7); c.stroke(); } });
  const card = paint(128, 64, (c) => { c.fillStyle = '#b79a70'; c.fillRect(0, 0, 128, 64); speck(c, 600, ['#a5885f', '#c6ab82']); });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [card, card, strike, strike, label, label])); const tray = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.0022, D - 0.0022), card); tray.position.x = -0.0065; g.add(tray); g.traverse((o) => { o.frustumCulled = false; }); return g;
}
export type { N };
