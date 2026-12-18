import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const FX = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uCA: { value: 0 }, uGrain: { value: 0.035 }, uHeat: { value: 0 }, uRain: { value: 0 }, uStatic: { value: 0 }, uCCTV: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uCA, uGrain, uHeat, uRain, uStatic, uCCTV; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    void main(){
      vec2 uv = vUv;
      // heat haze shimmer near fires / exhaust
      uv += uHeat * uHeat * 0.0011 * vec2(sin(uv.y*70.0 + uTime*8.0), cos(uv.x*60.0 + uTime*6.5)) * smoothstep(0.15, 0.9, 1.0 - uv.y);
      // raindrops on the lens
      if (uRain > 0.0) { vec2 g = uv * vec2(uRes.x/uRes.y, 1.0) * 9.0; vec2 id = floor(g); vec2 f = fract(g) - 0.5; float r = h(id);
        vec2 c = vec2(h(id+3.1)-0.5, fract(h(id+7.3) - uTime*0.05*r) - 0.5) * 0.6; float d = length(f - c); float drop = smoothstep(0.09*r+0.02, 0.0, d) * step(0.6, r);
        uv += (f - c) * drop * 0.06 * uRain; }
      // CCTV comms loss: horizontal tearing
      if (uStatic > 0.0) { float line = h(vec2(floor(uv.y*120.0), floor(uTime*24.0))); if (line < uStatic*0.18) uv.x += (h(vec2(uTime, uv.y)) - 0.5) * 0.08 * uStatic; }
      vec2 dir = (uv - 0.5); float ca = uCA * 0.012;
      vec3 col = vec3(texture2D(tDiffuse, uv + dir*ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - dir*ca).b);
      float n = h(uv*uRes + fract(uTime)*100.0);
      col += (n - 0.5) * uGrain;
      if (uCCTV > 0.5) { float l = dot(col, vec3(0.3,0.59,0.11)); col = mix(col, vec3(l*0.9, l*1.05, l*0.92), 0.65); col *= 0.92 + 0.08*sin(uv.y*uRes.y*1.6); col += (n-0.5)*0.07; }
      col = mix(col, vec3(n), uStatic * 0.35 * step(0.5, uCCTV + uStatic*0.4));
      // filmic grade: gentle S-curve contrast + saturation (linear HDR, before tone mapping)
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(vec3(lum), col, 1.16); col = max(col, 0.0); col = pow(col, vec3(1.07)) * 1.04;
      float v = smoothstep(0.95, 0.35, length(dir)*1.15); col *= mix(0.72, 1.0, v);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Post {
  composer?: EffectComposer; bloom?: UnrealBloomPass; fx?: ShaderPass; enabled = false;
  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {}
  configure(post: boolean, bloom: boolean, w: number, h: number) {
    this.composer?.dispose(); this.composer = undefined; this.enabled = post;
    if (!post) return;
    // multisampled HDR target so post-processing keeps MSAA edges
    const gl = this.renderer.getContext(); const canMS = this.renderer.capabilities.isWebGL2 && !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    const rt = new THREE.WebGLRenderTarget(w, h, { type: canMS ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: canMS ? 4 : 0 });
    const c = new EffectComposer(this.renderer, rt); c.addPass(new RenderPass(this.scene, this.camera));
    if (bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.38, 0.4, 2.0); c.addPass(this.bloom); } else this.bloom = undefined;
    this.fx = new ShaderPass(FX); c.addPass(this.fx); c.addPass(new OutputPass());
    c.setSize(w, h); this.composer = c;
  }
  setSize(w: number, h: number) { this.composer?.setSize(w, h); if (this.fx) this.fx.uniforms.uRes.value.set(w, h); }
  render(dt: number, o: { ca: number; heat: number; rain: boolean; stat: number; cctv: boolean; time: number }) {
    if (!this.composer || !this.enabled) { this.renderer.render(this.scene, this.camera); return; }
    const u = this.fx!.uniforms; u.uTime.value = o.time; u.uCA.value = o.ca; u.uHeat.value = o.heat; u.uRain.value = o.rain ? 1 : 0; u.uStatic.value = o.stat; u.uCCTV.value = o.cctv ? 1 : 0;
    this.composer.render(dt);
  }
}
