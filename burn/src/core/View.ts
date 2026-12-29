import * as THREE from 'three/webgpu';
import { T, type N } from './tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import type { VolumeRenderer } from '../fire/VolumeRenderer';

const { Fn, uniform, texture, screenUV, vec2, vec3, vec4, float, dot, mix, smoothstep, length, abs, exp, renderOutput, screenCoordinate, fract, sin, textureSize, int, max } = T;

/** Owns the HDR scene target and the final composite: fire, haze, bloom, grade. */
export class View {
  readonly target: THREE.RenderTarget;
  private pipeline: THREE.RenderPipeline;
  uBloom = uniform(0.16); uHeat = uniform(0); uGrain = uniform(0.018); uTime = uniform(0); uFade = uniform(1);
  width = 4; height = 4;

  constructor(private renderer: THREE.WebGPURenderer, makeVolume: (depth: THREE.Texture) => VolumeRenderer, aa: boolean, makeFar?: (depth: THREE.Texture) => VolumeRenderer) {
    this.target = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.target.depthTexture = new THREE.DepthTexture(4, 4);
    this.target.depthTexture.type = THREE.FloatType;
    this.volume = makeVolume(this.target.depthTexture); if (makeFar) this.far = makeFar(this.target.depthTexture);
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false;
    this.build(aa);
  }
  volume: VolumeRenderer;
  /** Second, simpler volume for fires away from the simulated one. */
  far: VolumeRenderer | null = null; private uFar = uniform(0); farOn = false;

  private build(aa: boolean) {
    const sceneT = texture(this.target.texture), depthT = texture(this.target.depthTexture!);
    const vol = this.volume;
    const hdr = Fn(() => {
      const uv = screenUV, aux = vol.outAux.sample(uv);
      const wob = aux.xy.mul(0.16).add(vec2(sin(uv.y.mul(70).add(this.uTime.mul(7))), sin(uv.x.mul(50).sub(this.uTime.mul(6)))).mul(this.uHeat.mul(0.0011)));
      const suv = uv.add(wob);
      // never let haze drag a nearer object's edge into the background
      const keep = smoothstep(-0.0004, 0.0001, depthT.sample(uv).x.sub(depthT.sample(suv).x)).oneMinus();
      const base = sceneT.sample(mix(uv, suv, keep)).rgb;
      // depth-aware upsample of the half-resolution volume
      const px = vec2(1).div(vec2(textureSize(vol.out, int(0)))), z0 = depthT.sample(uv).x;
      const acc = vec4(0).toVar(), wsum = float(0).toVar();
      for (const o of [[0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]]) {
        const u = uv.add(px.mul(vec2(o[0], o[1])));
        const w = exp(abs(depthT.sample(u).x.sub(z0)).mul(-900)).add(0.002);
        acc.addAssign(vol.out.sample(u).mul(w)); wsum.addAssign(w);
      }
      const v = acc.div(wsum);
      if (!this.far) return vec4(base.mul(v.w).add(v.xyz), 1);
      // two volumes: the nearer one covers the other
      const f = mix(vec4(0, 0, 0, 1), this.far.out.sample(uv), this.uFar).toVar(), near = this.far.outAux.sample(uv).z.lessThan(vol.outAux.sample(uv).z);
      const lit = T.select(near, f.xyz.add(v.xyz.mul(f.w)), v.xyz.add(f.xyz.mul(v.w)));
      return vec4(base.mul(v.w).mul(f.w).add(lit), 1);
    })();
    const hdrTex = T.convertToTexture(hdr);
    const glow = bloom(hdrTex, 1, 0.62, 0.85);
    const graded = Fn(() => {
      const uv = screenUV, c = hdrTex.sample(uv).rgb.toVar();
      const g = glow.rgb;
      c.addAssign(g.mul(this.uBloom));
      const d = length(uv.sub(0.5));
      c.mulAssign(mix(1, float(1).sub(smoothstep(0.35, 0.95, d).mul(0.55)), 1));
      c.addAssign(vec3(0.5, 0.12, 0.02).mul(this.uHeat).mul(smoothstep(0.25, 0.8, d)).mul(0.35));
      return vec4(c.mul(this.uFade), 1);
    })();
    const out = renderOutput(graded);
    const aaOut: N = aa ? fxaa(out) : out;
    this.pipeline.outputNode = Fn(() => {
      const c = vec4(aaOut).toVar();
      const n = fract(sin(dot(screenCoordinate.xy.add(fract(this.uTime).mul(61)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      c.rgb.addAssign(n.mul(this.uGrain));
      return vec4(max(c.rgb, 0), 1);
    })();
  }

  setSize(w: number, h: number) {
    this.width = w; this.height = h;
    this.target.setSize(w, h); this.volume.setSize(w, h); this.far?.setSize(w, h);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number) {
    const r = this.renderer; this.uTime.value += dt;
    r.setRenderTarget(this.target); r.render(scene, camera); r.setRenderTarget(null);
    this.volume.render(r, camera, dt); if (this.far && this.farOn) this.far.render(r, camera, dt); this.uFar.value = this.farOn ? 1 : 0;
    if (this.capture) r.setRenderTarget(this.capture);
    this.pipeline.render(); r.setRenderTarget(null);
  }
  /** Set by the headless test harness, which cannot read a WebGPU canvas. */
  capture: THREE.RenderTarget | null = null;
}
