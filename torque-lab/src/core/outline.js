// Screen-space outline. Selected and hovered parts are drawn as flat masks, then a
// full-screen pass traces their silhouettes on top of the finished picture.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { LAYER } from './select.js';

export class Outline {
  constructor(renderer) {
    this.r = renderer;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, samples: 0 });
    const flat = (color) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
    this.red = flat(new THREE.Color(1, 0, 0)); this.green = flat(new THREE.Color(0, 1, 0));
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tMask: { value: this.rt.texture }, uPx: { value: new THREE.Vector2() }, uW: { value: 2 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tMask; uniform vec2 uPx; uniform float uW; varying vec2 vUv;
        vec2 ring(float r){ vec2 m = vec2(0.0); for (int i = 0; i < 12; i++) { float a = float(i) * 0.5235988; m += texture2D(tMask, vUv + vec2(cos(a), sin(a)) * uPx * r).rg; } return m / 12.0; }
        void main(){
          vec2 here = texture2D(tMask, vUv).rg, inner = ring(uW), outer = ring(uW * 2.1);
          vec2 out1 = 1.0 - here;
          float line = smoothstep(0.02, 0.32, inner.r) * out1.r, halo = smoothstep(0.02, 0.30, outer.r) * out1.r;
          float hov = smoothstep(0.02, 0.32, inner.g) * out1.g;
          vec3 c = mix(vec3(1.0), vec3(0.122, 0.267, 0.85), max(line, hov));
          float a = max(max(line, halo * 0.75), hov * 0.7);
          a = max(a, here.r * 0.05);
          gl_FragColor = vec4(here.r > 0.5 ? vec3(0.122, 0.267, 0.85) : c, a);
        }`,
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    }));
  }
  resize(w, h, pr) {
    const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr));
    this.rt.setSize(W, H);
    this.quad.material.uniforms.uPx.value.set(1 / W, 1 / H);
    this.quad.material.uniforms.uW.value = Math.max(1.3, 2.1 * pr);
  }
  render(scene, camera, selected, hovered) {
    if (!selected && !hovered) return;
    const r = this.r, bg = scene.background, mask = camera.layers.mask, auto = r.autoClear, col = new THREE.Color(), al = r.getClearAlpha();
    r.getClearColor(col);
    scene.background = null; r.autoClear = false;
    r.setRenderTarget(this.rt); r.setClearColor(0x000000, 0); r.clear();
    for (const [on, layer, mat] of [[hovered, LAYER.hover, this.green], [selected, LAYER.select, this.red]]) {
      if (!on) continue;
      camera.layers.set(layer); scene.overrideMaterial = mat;
      r.render(scene, camera);
    }
    scene.overrideMaterial = null; camera.layers.mask = mask; scene.background = bg;
    r.setRenderTarget(null); r.setClearColor(col, al);
    this.quad.render(r);
    r.autoClear = auto;
  }
}
