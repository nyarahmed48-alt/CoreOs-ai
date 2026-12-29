import * as THREE from 'three/webgpu';
import { T, type N } from '../core/tsl';
import type { FluidSim } from './FluidSim';
import { BB_MIN, BB_MAX } from '../core/blackbody';

const {
  Fn, If, Loop, Break, vec2, vec3, vec4, float, int, uniform, uniformArray, texture, texture3D, screenUV, screenCoordinate,
  max, min, exp, pow, mix, smoothstep, clamp, dot, length, normalize, fract, abs, select, mrt, getViewPosition, textureSize,
} = T;

export const MAX_PLUMES = 8;
/** Analytic flame used where the solver is not available (WebGL2). */
export interface Plume { pos: THREE.Vector3; radius: number; height: number; smoke: number; dark: number; kind: number }

export class VolumeRenderer {
  /** 0.5 = half resolution. */
  scale = 0.5;
  steps = uniform(72, 'int');
  uFlame = uniform(15);
  uFlameSigma = uniform(7);
  uSunCol = uniform(new THREE.Color(0, 0, 0));
  uAmbient = uniform(new THREE.Color(0, 0, 0));
  uGlow = uniform(1.1);
  uTime = uniform(0);
  uFrame = uniform(0);
  uFocus = uniform(new THREE.Vector3());
  uBlend = uniform(0.7);

  private uCam = uniform(new THREE.Vector3());
  private uCamW = uniform(new THREE.Matrix4());
  private uProjInv = uniform(new THREE.Matrix4());
  private uPrevVP = uniform(new THREE.Matrix4());
  private prevVP = new THREE.Matrix4();
  private uWind = uniform(new THREE.Vector3());
  private boxMin = uniform(new THREE.Vector3()); private boxMax = uniform(new THREE.Vector3());
  private plumeA = Array.from({ length: MAX_PLUMES }, () => new THREE.Vector4());
  private plumeB = Array.from({ length: MAX_PLUMES }, () => new THREE.Vector4());
  private uPlumes = uniform(0, 'int');

  private march: THREE.RenderTarget;
  private hist: THREE.RenderTarget[];
  private flip = 0;
  private quad: THREE.QuadMesh; private resolveQuad: THREE.QuadMesh;
  private depthNode: N; private histNode: N;
  /** Resolved radiance + transmittance, and (haze xy, distance). Read by the compositor. */
  readonly out: N;
  readonly outAux: N;
  private sim: FluidSim | null;

  constructor(sim: FluidSim | null, private noise: THREE.Data3DTexture, private lut: THREE.DataTexture, depth: THREE.Texture) {
    this.sim = sim;
    const rt = (count: number) => {
      const r = new THREE.RenderTarget(4, 4, { count, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      r.textures[0].name = 'output'; if (count > 1) r.textures[1].name = 'aux';
      return r;
    };
    this.march = rt(2); this.hist = [rt(2), rt(2)];
    this.depthNode = texture(depth);

    const m = new THREE.NodeMaterial();
    m.blending = THREE.NoBlending; m.depthTest = m.depthWrite = false;
    const res = this.buildMarch();
    m.mrtNode = mrt({ output: res.get('color'), aux: res.get('aux') });
    m.fragmentNode = null as any; (m as any).colorNode = res.get('color'); (m as any).outputNode = res.get('color');
    this.quad = new THREE.QuadMesh(m); this.quad.name = 'Volume march';

    const cur = texture(this.march.textures[0]), aux = texture(this.march.textures[1]);
    this.histNode = texture(this.hist[1].textures[0]);
    const r = new THREE.NodeMaterial(); r.blending = THREE.NoBlending; r.depthTest = r.depthWrite = false;
    const resolved = Fn(() => {
      const uv = screenUV, px = vec2(1).div(vec2(textureSize(cur, int(0)))).toVar();
      const c = cur.sample(uv).toVar(), a = aux.sample(uv).toVar();
      const lo = c.toVar(), hi = c.toVar(), avg = c.toVar();
      for (const o of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const s = cur.sample(uv.add(px.mul(vec2(o[0], o[1])))).toVar();
        lo.assign(min(lo, s)); hi.assign(max(hi, s)); avg.addAssign(s);
      }
      const ray = this.rayDir(uv), wp = this.uCam.add(ray.mul(a.z));
      const clip = this.uPrevVP.mul(vec4(wp, 1)).toVar();
      const ndc = clip.xy.div(clip.w);
      const puv = vec2(ndc.x.mul(0.5).add(0.5), ndc.y.mul(-0.5).add(0.5)).toVar();
      const ok = puv.x.greaterThan(0).and(puv.x.lessThan(1)).and(puv.y.greaterThan(0)).and(puv.y.lessThan(1));
      const h = clamp(this.histNode.sample(puv), lo, hi);
      return mix(mix(c, avg.div(5), 0.12), h, select(ok, this.uBlend, 0));
    })();
    r.mrtNode = mrt({ output: resolved, aux: aux.sample(screenUV) });
    (r as any).colorNode = resolved; (r as any).outputNode = resolved;
    this.resolveQuad = new THREE.QuadMesh(r); this.resolveQuad.name = 'Volume resolve';
    this.out = texture(this.hist[0].textures[0]); this.outAux = texture(this.hist[0].textures[1]);
  }

  private rayDir(uv: N): N {
    const v = getViewPosition(uv, float(0.5), this.uProjInv);
    return normalize(this.uCamW.mul(vec4(v, 0)).xyz);
  }

  /** (temperature, flame, smoke, soot) at a world position. */
  private field(p: N): N {
    if (this.sim) {
      const uvw = p.sub(this.sim.uOrigin).div(this.sim.uSize);
      return texture3D(this.sim.scalar, uvw, 0);
    }
    const A = uniformArray(this.plumeA, 'vec4'), B = uniformArray(this.plumeB, 'vec4');
    return Fn(([p]: N[]) => {
      const out = vec4(0).toVar();
      Loop({ start: int(0), end: this.uPlumes, type: 'int' }, ({ i }: N) => {
        const a = A.element(i), b = B.element(i);
        const q = p.sub(a.xyz).toVar(), h = q.y.div(b.x).toVar(), hc = max(h, 0);
        q.xz.subAssign(this.uWind.xz.mul(pow(hc, 1.4)).mul(b.x).mul(0.22));
        const f = float(0.3).div(a.w.add(0.12));
        const up = this.uTime.mul(float(1.5).add(b.x)).mul(0.55);
        const n = texture3D(this.noise, vec3(p.x, p.y.mul(0.5).sub(up), p.z).mul(f).add(float(i).mul(0.37)), 0).toVar();
        const n2 = texture3D(this.noise, vec3(p.x, p.y.mul(0.45).sub(up.mul(1.4)), p.z).mul(f.mul(2.7)).add(this.uTime.mul(0.021)), 0);
        q.xz.addAssign(n.xz.sub(0.5).mul(a.w).mul(hc.mul(2.4).add(0.35)));
        const rr = length(q.xz).div(a.w);
        const body = float(1).sub(rr.div(mix(1.05, 0.34, clamp(h, 0, 1)))).toVar();
        const tongues = n.w.sub(0.5).mul(1.5).add(n2.w.sub(0.5).mul(0.8));
        const cut = smoothstep(1.75, 0.9, h), y = clamp(body.mul(1.7).add(tongues.mul(hc.mul(1.3).add(0.2))).sub(hc.mul(0.95)), 0, 1).mul(smoothstep(-0.12, 0.02, h)).mul(cut);
        const wide = float(1).sub(rr.div(hc.mul(0.75).add(0.7))).add(tongues.mul(0.9));
        const s = clamp(wide, 0, 1).mul(smoothstep(0.45, 1.3, h)).mul(exp(hc.mul(-0.33))).mul(b.y);
        out.addAssign(vec4(y.mul(0.95), y, s, s.mul(b.z)));
      });
      return vec4(min(out.xy, vec2(1)), out.zw);
    })(p);
  }

  private buildMarch() {
    const { uTime, sim } = this;
    const bb = (k: N) => texture(this.lut, vec2(clamp(k.sub(BB_MIN).div(BB_MAX - BB_MIN), 0.004, 0.996), 0.5), 0).rgb;
    return Fn(() => {
      const uv = screenUV, depth = this.depthNode.sample(uv).x;
      const vp = getViewPosition(uv, depth, this.uProjInv);
      const sceneDist = length(vp), ro = this.uCam, rd = this.rayDir(uv).toVar();
      const bmin = sim ? sim.uOrigin : this.boxMin, bmax = sim ? sim.uOrigin.add(sim.uSize) : this.boxMax;
      const inv = vec3(1).div(rd), t0 = bmin.sub(ro).mul(inv), t1 = bmax.sub(ro).mul(inv);
      const a = min(t0, t1), b = max(t0, t1);
      const tn = max(max(a.x, max(a.y, a.z)), 0.02).toVar(), tf = min(min(b.x, min(b.y, b.z)), sceneDist).toVar();
      const L = vec3(0).toVar(), Tr = float(1).toVar(), haze = vec2(0).toVar(), dW = float(0).toVar(), dS = float(0).toVar();
      const size = bmax.sub(bmin).toVar(), h = sim ? sim.uH : size.x.div(96);
      const nf = float(0.072).div(h).toVar();
      If(tf.greaterThan(tn), () => {
        const px = screenCoordinate.xy.add(this.uFrame.mul(5.588238));
        const ign = fract(fract(dot(px, vec2(0.06711056, 0.00583715))).mul(52.9829189)).toVar();
        const fine = max(h.mul(1.05), tf.sub(tn).div(float(this.steps))).toVar();
        const t = tn.add(fine.mul(ign)).toVar(), ds = fine.toVar();
        const cosS = dot(rd, sim ? sim.uSunDir : vec3(0, 1, 0));
        const phase = float(0.55).add(float(0.75).mul(pow(max(cosS, 0), 6)));
        // two overlapping flow phases carry the fine detail along with the gas
        const T1 = uTime.mul(2.6), f1 = fract(T1), f2 = fract(T1.add(0.5));
        const o1 = T1.sub(f1).mul(0.3819), o2 = T1.add(0.5).sub(f2).mul(0.6173).add(0.31);
        const w2 = abs(f1.sub(0.5)).mul(2).toVar();
        Loop(this.steps, () => {
          If(t.greaterThan(tf), () => { Break(); });
          const p = ro.add(rd.mul(t)).toVar(), uvw = p.sub(bmin).div(size).toVar();
          const s = this.field(p).toVar();
          const any = s.y.add(s.z.mul(0.6)).add(s.x.mul(0.3)).toVar();
          ds.assign(fine);
          If(any.greaterThan(0.004), () => {
            const vel = sim ? texture3D(sim.velocity, uvw, 0).toVar() : vec4(0, 2, 0, s.w).toVar();
            const q1 = p.sub(vel.xyz.mul(f1.mul(0.385))).mul(vec3(1, 0.24, 1)).mul(nf).add(o1);
            const q2 = p.sub(vel.xyz.mul(f2.mul(0.385))).mul(vec3(1, 0.24, 1)).mul(nf).add(o2);
            const n = mix(texture3D(this.noise, q1, 0), texture3D(this.noise, q2, 0), w2).toVar();
            // edges of the volume fade so the box is never seen
            const e = min(min(uvw.x, uvw.x.oneMinus()), min(uvw.z, uvw.z.oneMinus()));
            const edge = smoothstep(0, 0.09, e).mul(smoothstep(1, 0.72, uvw.y)).toVar();

            // finer strands ride on the same flow; both only erode, never add flame
            const n3 = texture3D(this.noise, mix(q1, q2, w2.greaterThan(0.5).select(1, 0)).mul(2.9).add(0.17), 0).w.sub(0.5).toVar();
            const str = n.w.sub(0.5).mul(1.25).add(n3.mul(0.85)).toVar();
            const y = s.y.sub(max(str.add(0.13), -0.05).mul(mix(0.66, 0.4, s.y))).sub(0.02).toVar();
            // emission peaks in the reaction zone; the fuel-rich inside is more transparent
            const body = smoothstep(0.05, 0.125, y).mul(mix(1, 0.32, smoothstep(0.3, 0.9, y))).mul(edge).toVar();
            // colour follows gas temperature: pale yellow where it burns hardest, deep orange at the tips
            const K = mix(1190, 1870, smoothstep(0.18, 1.12, s.x.add(str.mul(-0.55)).add(y.mul(0.12)))).toVar();
            const kind = clamp(vel.w, 0, 1);
            K.subAssign(kind.mul(150));
            const sf = body.mul(this.uFlameSigma).mul(mix(1, 1.7, kind)).toVar();

            const sm = max(s.z.sub(max(n.w.sub(0.42).add(n3.mul(0.35)), 0).mul(1.5).mul(min(s.z, 0.3)).mul(2)), 0).mul(edge).toVar();
            const dark = clamp(s.w.div(max(s.z, 1e-4)), 0, 1);
            const sigS = sm.mul(sim ? sim.uSmokeSigma : 9).toVar();
            const li = sim ? texture3D(sim.light, uvw, 0) : vec4(exp(uvw.y.mul(-4)).mul(0.5), 0.75, 0, 0);
            const glow = vec3(1, 0.36, 0.085).mul(li.x).mul(this.uGlow);
            const lit = this.uSunCol.mul(li.y).mul(phase).add(this.uAmbient.mul(li.y.mul(0.6).add(0.4))).add(glow);
            const alb = mix(vec3(0.8, 0.79, 0.77), vec3(0.045, 0.042, 0.04), pow(dark, 0.7));
            // soot still incandescent just above the flame
            const hotSoot = bb(s.x.mul(700).add(900)).mul(smoothstep(0.35, 0.8, s.x)).mul(this.uFlame).mul(0.16);
            // blue premixed base where fuel vapour has not made soot yet
            const blue = vec3(0.05, 0.16, 0.75).mul(kind.mul(0.6).add(0.12)).mul(smoothstep(0.55, 0.95, s.y)).mul(smoothstep(0.95, 0.5, s.x)).mul(0.9);

            const ext = sf.add(sigS).toVar(), tr = exp(ext.mul(ds).negate()).toVar();
            const src = bb(K).mul(this.uFlame).mul(sf).add(lit.mul(alb).add(hotSoot).mul(sigS)).div(max(ext, 1e-4));
            const w = float(1).sub(tr).mul(Tr).toVar();
            L.addAssign(src.mul(w)).addAssign(blue.mul(ds).mul(Tr).mul(4));
            dW.addAssign(w); dS.addAssign(w.mul(t));
            Tr.mulAssign(tr);
            haze.addAssign(n.xy.sub(0.5).mul(clamp(s.x, 0, 1)).mul(ds).mul(edge));
          }).Else(() => { ds.assign(fine.mul(1.9)); });
          If(Tr.lessThan(0.012), () => { Break(); });
          t.addAssign(ds);
        });
      });
      const dist = select(dW.greaterThan(0.01), dS.div(max(dW, 1e-3)), length(this.uFocus.sub(ro)));
      const out: any = T.struct({ color: 'vec4', aux: 'vec4' }, 'Vol' + (sim ? 'S' : 'P'));
      return out(vec4(L, Tr), vec4(haze.div(max(dist, 0.5)), dist, 1));
    })().toVar();
  }

  setPlumes(list: Plume[], box: THREE.Box3) {
    const n = Math.min(list.length, MAX_PLUMES);
    for (let i = 0; i < n; i++) {
      const p = list[i];
      this.plumeA[i].set(p.pos.x, p.pos.y, p.pos.z, p.radius); this.plumeB[i].set(p.height, p.smoke, p.dark, p.kind);
    }
    this.uPlumes.value = n; this.boxMin.value.copy(box.min); this.boxMax.value.copy(box.max);
  }

  setWind(w: THREE.Vector3) { this.uWind.value.copy(w); }

  setSize(w: number, h: number) {
    const W = Math.max(2, Math.round(w * this.scale)), H = Math.max(2, Math.round(h * this.scale));
    for (const r of [this.march, ...this.hist]) r.setSize(W, H);
  }

  render(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, dt: number) {
    this.uTime.value += dt; this.uFrame.value = (this.uFrame.value + 1) % 64;
    this.uCam.value.setFromMatrixPosition(camera.matrixWorld); this.uCamW.value.copy(camera.matrixWorld);
    this.uProjInv.value.copy(camera.projectionMatrixInverse);
    this.uPrevVP.value.copy(this.prevVP);
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(this.march); this.quad.render(renderer);
    const to = this.hist[this.flip], from = this.hist[1 - this.flip];
    this.histNode.value = from.textures[0];
    renderer.setRenderTarget(to); this.resolveQuad.render(renderer);
    renderer.setRenderTarget(old);
    this.out.value = to.textures[0]; this.outAux.value = to.textures[1];
    this.flip = 1 - this.flip;
    this.prevVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  }

  setDepth(t: THREE.Texture) { this.depthNode.value = t; }
  dispose() { this.march.dispose(); this.hist.forEach((h) => h.dispose()); }
}
