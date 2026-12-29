import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Preset } from './quality';

const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Compact screen-space ambient occlusion from the depth buffer: half resolution, then a depth-aware blur. */
class AoPass extends Pass {
  private rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private cam: THREE.PerspectiveCamera;
  private ao: FullScreenQuad; private mix: FullScreenQuad;
  private u = { tDepth: { value: null as THREE.Texture | null }, uInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() } };
  private um = { tDiffuse: { value: null as THREE.Texture | null }, tAo: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null }, uPx: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() } };
  constructor(cam: THREE.PerspectiveCamera) {
    super(); this.cam = cam;
    this.ao = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: vs, depthTest: false, depthWrite: false, fragmentShader: `
      varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uInv; uniform mat4 uProj; uniform vec2 uPx;
      vec3 vp(vec2 uv){ vec4 p = uInv * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
      void main(){
        vec3 p = vp(vUv); if (p.z < -14.0) { gl_FragColor = vec4(1.0); return; }
        vec3 l = p - vp(vUv - vec2(uPx.x, 0.0)), r = vp(vUv + vec2(uPx.x, 0.0)) - p, d = p - vp(vUv - vec2(0.0, uPx.y)), u = vp(vUv + vec2(0.0, uPx.y)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
        float a0 = 6.2831 * fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
        float R = 0.17, occ = 0.0; vec2 k = vec2(uProj[0][0], uProj[1][1]) * 0.5 / -p.z;
        for (int i = 0; i < 14; i++) {
          float f = (float(i) + 0.5) / 14.0, a = a0 + float(i) * 2.39996;
          vec3 q = vp(vUv + vec2(cos(a), sin(a)) * f * R * k) - p; float len = length(q) + 1e-4;
          occ += max(0.0, dot(q / len, n) - 0.12) * smoothstep(R * 1.6, R * 0.3, len);
        }
        gl_FragColor = vec4(vec3(clamp(1.0 - occ / 14.0 * 2.1, 0.0, 1.0)), 1.0);
      }` }));
    this.mix = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.um, vertexShader: vs, depthTest: false, depthWrite: false, fragmentShader: `
      varying vec2 vUv; uniform sampler2D tDiffuse, tAo, tDepth; uniform vec2 uPx; uniform vec2 uNF;
      float z(vec2 u){ float d = texture2D(tDepth, u).x * 2.0 - 1.0; return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - d * (uNF.y - uNF.x)); }
      void main(){
        float c = z(vUv), s = 0.0, w = 0.0;
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 u = vUv + vec2(float(x), float(y)) * uPx; float k = exp(-abs(z(u) - c) * 30.0 / c) + 1e-4; s += texture2D(tAo, u).r * k; w += k; }
        vec4 col = texture2D(tDiffuse, vUv); float lum = dot(col.rgb, vec3(0.3, 0.6, 0.1));
        gl_FragColor = vec4(col.rgb * mix(s / w, 1.0, smoothstep(0.7, 1.6, lum)), col.a);
      }` }));
  }
  override setSize(w: number, h: number): void { this.rt.setSize(w >> 1, h >> 1); this.u.uPx.value.set(1 / w, 1 / h); this.um.uPx.value.set(2 / w, 2 / h); }
  override render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    this.u.tDepth.value = this.um.tDepth.value = read.depthTexture; this.u.uInv.value.copy(this.cam.projectionMatrixInverse); this.u.uProj.value.copy(this.cam.projectionMatrix);
    this.um.uNF.value.set(this.cam.near, this.cam.far);
    r.setRenderTarget(this.rt); this.ao.render(r);
    this.um.tDiffuse.value = read.texture; this.um.tAo.value = this.rt.texture;
    r.setRenderTarget(this.renderToScreen ? null : write); this.mix.render(r);
  }
  override dispose(): void { this.rt.dispose(); this.ao.dispose(); this.mix.dispose(); }
}

export class Post {
  private composer: EffectComposer | null = null;
  private passes: Pass[] = [];
  constructor(private r: THREE.WebGLRenderer, private scene: THREE.Scene, private cam: THREE.PerspectiveCamera) {}
  configure(p: Preset, w: number, h: number): void {
    this.passes.forEach((x) => x.dispose()); this.composer?.dispose(); this.composer = null; this.passes = [];
    if (!p.composer) return;
    const d = this.r.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(w * d, h * d, { type: THREE.HalfFloatType, samples: p.samples });
    if (p.ao) rt.depthTexture = new THREE.DepthTexture(w * d, h * d);
    this.composer = new EffectComposer(this.r, rt);
    this.passes.push(new RenderPass(this.scene, this.cam));
    if (p.ao) this.passes.push(new AoPass(this.cam));
    if (p.bloom) this.passes.push(new UnrealBloomPass(new THREE.Vector2(w, h), 0.16, 0.5, 1.6));
    this.passes.push(new OutputPass());
    this.passes.forEach((x) => this.composer!.addPass(x));
    this.composer.setSize(w, h);
  }
  render(): void { if (this.composer) this.composer.render(); else this.r.render(this.scene, this.cam); }
}
