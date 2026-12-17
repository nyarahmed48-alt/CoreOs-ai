import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * WebGL2 renderer with HDR composer: RenderPass → UnrealBloom → OutputPass
 * (ACES Filmic tone mapping + sRGB). Shadows are soft PCF.
 */
export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private readonly renderPass: RenderPass;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  quality: 'high' | 'medium' = 'high';

  constructor(private readonly container: HTMLElement, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    // Many mobile GPUs cannot render into float targets (no EXT_color_buffer_float) or
    // multisample them: pick what the device supports, else render straight to screen.
    const gl = this.renderer.getContext();
    const ext = this.renderer.extensions;
    const floatOK = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
    const maxSamples = (gl as WebGL2RenderingContext).getParameter((gl as WebGL2RenderingContext).MAX_SAMPLES) as number;
    this.direct = !floatOK;
    if (this.direct) console.warn('[PITCHCRAFT] float render targets unsupported: rendering without post-processing');
    const size = new THREE.Vector2(container.clientWidth, container.clientHeight);
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: floatOK ? Math.min(4, maxSamples || 0) : 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(size.clone().multiplyScalar(0.5), 0.55, 0.6, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', () => this.resize());
    // if the GPU drops the context (memory pressure), recover by reloading once restored
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('[PITCHCRAFT] WebGL context lost');
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());
  }

  /** true = render the scene straight to the canvas (no composer / bloom) */
  direct = false;
  private checks = 0;
  private blackChecks = 0;
  private frame = 0;
  private readonly px = new Uint8Array(4);

  /**
   * Safety net: sample the composited frame a few times after each scene
   * change; if the post-processing chain yields pure black (unsupported
   * framebuffer on this GPU) switch to direct rendering.
   */
  private verifyOutput(): void {
    if (this.direct || this.checks <= 0) return;
    this.frame++;
    if (this.frame % 10 !== 0) return;
    this.checks--;
    const gl = this.renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    let max = 0;
    for (const [fx, fy] of [[0.5, 0.45], [0.3, 0.4], [0.7, 0.4], [0.4, 0.6], [0.6, 0.6], [0.5, 0.3]] as [number, number][]) {
      gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px);
      max = Math.max(max, this.px[0]!, this.px[1]!, this.px[2]!);
    }
    if (max < 4) this.blackChecks++;
    else this.blackChecks = 0;
    if (this.blackChecks >= 4) {
      this.direct = true;
      console.warn('[PITCHCRAFT] post-processing produced a black frame: switching to direct rendering');
    }
  }

  get domElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  setScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.scene = scene;
    this.camera = camera;
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.checks = 12;
    this.blackChecks = 0;
    this.resize();
  }

  setBloom(strength: number, threshold: number, radius = 0.6): void {
    this.bloom.strength = strength;
    this.bloom.threshold = threshold;
    this.bloom.radius = radius;
  }

  setExposure(e: number): void {
    this.renderer.toneMappingExposure = e;
  }

  resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  }

  render(): void {
    if (this.direct) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.composer.render();
    this.verifyOutput();
  }

  get scene3d(): THREE.Scene {
    return this.scene;
  }
}
