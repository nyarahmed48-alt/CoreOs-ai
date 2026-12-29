export type Quality = 'low' | 'medium' | 'high';
export type QualityChoice = Quality | 'auto';

export interface Preset {
  /** Upper limit on device pixel ratio. */
  dpr: number;
  shadow: number;
  composer: boolean;
  samples: number;
  ao: boolean;
  bloom: boolean;
  /** Table mirror resolution, 0 = off. */
  mirror: number;
  beams: boolean;
  crowdRows: number;
  aniso: number;
}

export const PRESETS: Record<Quality, Preset> = {
  low: { dpr: 1, shadow: 1024, composer: false, samples: 0, ao: false, bloom: false, mirror: 0, beams: false, crowdRows: 6, aniso: 4 },
  medium: { dpr: 1.5, shadow: 1024, composer: true, samples: 4, ao: false, bloom: true, mirror: 384, beams: true, crowdRows: 8, aniso: 8 },
  high: { dpr: 2, shadow: 2048, composer: true, samples: 4, ao: true, bloom: true, mirror: 768, beams: true, crowdRows: 10, aniso: 16 },
};

const ORDER: Quality[] = ['low', 'medium', 'high'];

/** First guess from the hardware; AutoQuality corrects it from measured frame times. */
export function guessQuality(gl: WebGLRenderingContext | WebGL2RenderingContext): Quality {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(gpu)) return 'low';
  const mobile = matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  if (mobile) return cores >= 6 ? 'medium' : 'low';
  if (/rtx|radeon rx|apple m\d|geforce gtx 1[06-9]|arc/.test(gpu)) return 'high';
  return cores >= 8 ? 'high' : 'medium';
}

/** Steps quality down when frames stay slow, and back up once if there is plenty of headroom. */
export class AutoQuality {
  private acc = 0; private n = 0; private slow = 0; private fast = 0; private changes = 0;
  constructor(public current: Quality) {}
  reset(): void { this.acc = 0; this.n = 0; this.slow = 0; this.fast = 0; }
  sample(ms: number): Quality | null {
    if (ms > 250) return null; // tab switch or loading hitch
    this.acc += ms; this.n++;
    if (this.acc < 1500) return null;
    const avg = this.acc / this.n; this.acc = 0; this.n = 0;
    if (avg > 21) { this.slow++; this.fast = 0; } else if (avg < 12) { this.fast++; this.slow = 0; } else { this.slow = 0; this.fast = 0; }
    const i = ORDER.indexOf(this.current);
    if (this.slow >= 2 && i > 0) { this.reset(); this.changes++; return (this.current = ORDER[i - 1]); }
    if (this.fast >= 8 && i < 2 && this.changes === 0) { this.reset(); this.changes++; return (this.current = ORDER[i + 1]); }
    return null;
  }
}
