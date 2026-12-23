// WebGL renderer, post-processing chain, quality levels and automatic scaling.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { setAnisotropy } from './materials.js';
import { Outline } from './outline.js';
import { isGhost } from '../engine/skin.js';

export const LEVELS = {
  low:    { pr: 1.0,  shadow: 1024, sun: false, post: false, msaa: 0, bloom: false, ao: 0,  aniso: 2 },
  medium: { pr: 1.35, shadow: 1024, sun: true,  post: true,  msaa: 2, bloom: true,  ao: 0,  aniso: 4 },
  high:   { pr: 1.6,  shadow: 2048, sun: true,  post: true,  msaa: 4, bloom: true,  ao: 12, aniso: 8 },
  ultra:  { pr: 2.0,  shadow: 4096, sun: true,  post: true,  msaa: 4, bloom: true,  ao: 20, aniso: 16 },
};
const ORDER = ['low', 'medium', 'high', 'ultra'];

export class View {
  constructor(canvas, scene, camera) {
    this.scene = scene; this.camera = camera;
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.06;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.info.autoReset = false;
    r.localClippingEnabled = true; // for the cutaway view
    this.maxAniso = r.capabilities.getMaxAnisotropy();
    this.composer = null; this.env = null;
    this.outline = new Outline(this.r);
    this.lights = {};
    this.w = this.h = 1;
    this.mode = 'auto'; this.level = 'medium'; this.scale = 1;
    this.stat = { ms: 16, fps: 0, sum: 0, n: 0, settle: 0, good: 0, raised: false, capped: false };
  }
  phone() { return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900; }
  setMode(mode) {
    this.mode = LEVELS[mode] || mode === 'auto' ? mode : 'auto';
    this.scale = 1;
    Object.assign(this.stat, { sum: 0, n: 0, settle: 0, good: 0, raised: false, capped: false });
    this.apply(this.mode === 'auto' ? (this.phone() ? 'medium' : 'high') : this.mode);
  }
  apply(level) {
    this.level = level;
    const q = LEVELS[level], L = this.lights;
    setAnisotropy(Math.min(q.aniso, this.maxAniso));
    if (L.key && L.key.shadow.mapSize.x !== q.shadow) {
      L.key.shadow.mapSize.set(q.shadow, q.shadow);
      L.key.shadow.map?.dispose(); L.key.shadow.map = null;
    }
    if (L.sun) L.sun.castShadow = q.sun;
    this.r.shadowMap.needsUpdate = true;
    this.disposeComposer();
    if (q.post) {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q.msaa });
      const c = (this.composer = new EffectComposer(this.r, rt));
      c.addPass(new RenderPass(this.scene, this.camera));
      if (q.ao) {
        const ao = new GTAOPass(this.scene, this.camera, 4, 4);
        ao.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.4, thickness: 1.2, distanceFallOff: 1, scale: 1.15, samples: q.ao, screenSpaceRadius: false });
        ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1.5, rings: 2, samples: 12 });
        ao.blendIntensity = 0.95;
        // See-through parts must not cast occlusion on what is behind them.
        const draw = ao.render.bind(ao);
        ao.render = (...a) => { const off = []; this.scene.traverse((o) => { if (o.isMesh && o.visible && (isGhost(o) || (o.material.transparent && o.material.isShaderMaterial))) { o.visible = false; off.push(o); } }); draw(...a); for (const o of off) o.visible = true; };
        c.addPass(ao);
      }
      if (q.bloom) c.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.16, 0.55, 1.6));
      c.addPass(new OutputPass());
    }
    this.resize(this.w, this.h);
  }
  disposeComposer() {
    if (!this.composer) return;
    for (const p of this.composer.passes) p.dispose?.();
    this.composer.dispose();
    this.composer = null;
  }
  resize(w, h) {
    this.w = w; this.h = h;
    // Cap both the pixel ratio and the total pixel count (large 4K windows).
    let pr = Math.min(window.devicePixelRatio || 1, LEVELS[this.level].pr) * this.scale;
    const maxPx = { low: 1.3e6, medium: 2.3e6, high: 4.2e6, ultra: 8.4e6 }[this.level];
    pr = Math.min(pr, Math.sqrt(maxPx / Math.max(1, w * h)));
    this.r.setPixelRatio(pr);
    this.r.setSize(w, h, false);
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
    this.outline.resize(w, h, pr);
  }
  // Photograph the real room into a prefiltered reflection map, so every metal
  // surface mirrors the actual workshop. Re-run when the lighting changes.
  bakeEnvironment(hide, passes = 1) {
    const pm = new THREE.PMREMGenerator(this.r);
    const was = hide.map((o) => o.visible);
    hide.forEach((o) => (o.visible = false));
    const tm = this.r.toneMapping;
    this.r.toneMapping = THREE.NoToneMapping;
    this.r.shadowMap.needsUpdate = true;
    for (let i = 0; i < passes; i++) {
      const rt = pm.fromScene(this.scene, 0, 0.1, 40, { size: 256, position: new THREE.Vector3(0.3, 1.55, 1.0) });
      this.scene.environment = rt.texture;
      this.env?.dispose();
      this.env = rt;
    }
    this.r.toneMapping = tm;
    hide.forEach((o, i) => (o.visible = was[i]));
    this.r.shadowMap.needsUpdate = true;
    pm.dispose();
  }
  render(selected, hovered) {
    this.r.info.reset();
    if (this.composer) this.composer.render(); else this.r.render(this.scene, this.camera);
    this.outline.render(this.scene, this.camera, selected, hovered);
  }
  // Feed the time between consecutive drawn frames. Steps quality down when the
  // device cannot keep up, and tries one level higher once when it clearly can.
  sample(dt) {
    const s = this.stat;
    s.ms += (dt * 1000 - s.ms) * 0.08;
    s.sum += dt; s.n++;
    if (s.sum < 1.2 || s.n < 8) return null;
    const fps = (s.fps = s.n / s.sum);
    s.sum = 0; s.n = 0;
    if (this.mode !== 'auto') return null;
    if (s.settle++ < 1) return null; // ignore the warm-up window
    const floor = this.phone() ? 31 : 46, i = ORDER.indexOf(this.level);
    if (fps < floor) {
      s.good = 0;
      if (s.raised) s.capped = true;
      if (i > 0) { this.apply(ORDER[i - 1]); s.settle = 0; return this.level; }
      if (this.scale > 0.62) { this.scale *= 0.85; this.resize(this.w, this.h); s.settle = 0; }
    } else if (fps > 56 && !s.capped && !s.raised && i < 3 && !(this.phone() && i >= 2)) {
      if (++s.good >= 5) { s.raised = true; s.good = 0; s.settle = 0; this.apply(ORDER[i + 1]); return this.level; }
    }
    return null;
  }
}
