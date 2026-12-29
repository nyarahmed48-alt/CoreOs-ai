import * as THREE from 'three/webgpu';

/** Planck spectrum -> CIE XYZ -> linear sRGB. 900 K .. 2300 K. */
export const BB_MIN = 900, BB_MAX = 2300;
const g = (x: number, m: number, a: number, b: number) => Math.exp(-0.5 * ((x - m) / (x < m ? a : b)) ** 2);

export function blackbodyRGB(K: number): [number, number, number] {
  let X = 0, Y = 0, Z = 0;
  for (let nm = 390; nm <= 770; nm += 5) {
    const l = nm * 1e-9, B = 1e-14 * 3.7418e-16 / (l ** 5 * (Math.exp(0.014388 / (l * K)) - 1));
    X += B * (1.056 * g(nm, 599.8, 37.9, 31) + 0.362 * g(nm, 442, 16, 26.7) - 0.065 * g(nm, 501.1, 20.4, 26.2));
    Y += B * (0.821 * g(nm, 568.8, 46.9, 40.5) + 0.286 * g(nm, 530.9, 16.3, 31.1));
    Z += B * (1.217 * g(nm, 437, 11.8, 36) + 0.681 * g(nm, 459, 26, 13.8));
  }
  const r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z, gr = -0.9689 * X + 1.8758 * Y + 0.0415 * Z, b = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  const m = Math.max(r, gr, b);
  return [Math.max(0, r / m), Math.max(0, gr / m), Math.max(0, b / m)];
}

/**
 * Chromaticity is physical; the brightness curve is compressed (T^6.5 instead of the
 * roughly T^13 the eye would see) because a camera sensor holds detail across a flame.
 */
export function makeBlackbodyLUT(): THREE.DataTexture {
  const n = 128, d = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const K = BB_MIN + (BB_MAX - BB_MIN) * (i / (n - 1)), c = blackbodyRGB(Math.max(K, 1090)), l = (K / 1900) ** 6.5;
    d[i * 4] = c[0] * l; d[i * 4 + 1] = c[1] * l; d[i * 4 + 2] = c[2] * l; d[i * 4 + 3] = 1;
  }
  const h = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) h[i] = THREE.DataUtils.toHalfFloat(d[i]);
  const t = new THREE.DataTexture(h, n, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
