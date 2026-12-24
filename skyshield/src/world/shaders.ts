import * as THREE from 'three';
import { std, isLite } from '../core/materials';

/** Shared GLSL value-noise / fBm used by terrain, clouds and water. */
const NOISE_FULL = /* glsl */ `
  float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), u.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), u.x), u.y); }
  float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
`;

/** Noise layers cost the most on phone graphics chips: light mode uses 2 instead of 5. */
const NOISE = () => isLite() ? NOISE_FULL.replace('i < 5', 'i < 2') : NOISE_FULL;

export interface TerrainOpts { base: THREE.Color; alt: THREE.Color; dry: THREE.Color; fields: boolean; cityHalf: number; sand: boolean }

/**
 * World-space terrain: macro colour variation, farmland patchwork outside the city, dirt tracks,
 * and the tiled detail texture faded with distance, so the ground never shows a repeating pattern.
 */
export function terrainMaterial(detail: THREE.Texture, o: TerrainOpts) {
  const m = std({ map: detail, roughness: 0.95 });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uBase: { value: o.base }, uAlt: { value: o.alt }, uDry: { value: o.dry }, uFields: { value: o.fields ? 1 : 0 }, uHalf: { value: o.cityHalf }, uSand: { value: o.sand ? 1 : 0 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform vec3 uBase, uAlt, uDry; uniform float uFields, uHalf, uSand;\n${NOISE()}`)
      .replace('#include <map_fragment>', `
        vec2 w = vWP.xz;
        float macro = fbm(w * 0.0006), mid = fbm(w * 0.004 + 7.0), fine = vnoise(w * 0.05);
        vec3 col = mix(uBase, uAlt, smoothstep(0.35, 0.7, macro));
        col = mix(col, uDry, smoothstep(0.55, 0.85, mid) * 0.55);
        // farmland patchwork beyond the suburbs
        float out_ = smoothstep(uHalf + 250.0, uHalf + 900.0, max(abs(w.x), abs(w.y)));
        if (uFields > 0.5) { vec2 fw = (w + vec2(fbm(w*0.002)*120.0)) / vec2(260.0, 180.0); vec2 cell = floor(fw); float r = h21(cell);
          vec3 field = r < 0.3 ? uAlt * vec3(1.05, 1.15, 0.85) : r < 0.55 ? uDry * 1.05 : r < 0.7 ? vec3(0.42, 0.36, 0.24) : uBase * 0.9;
          vec2 fc = fract(fw); float rows = 0.92 + 0.08 * sin((r > 0.5 ? fc.x : fc.y) * 120.0);
          float hedge = 1.0 - (1.0 - smoothstep(0.0, 0.02, fc.x) * smoothstep(1.0, 0.98, fc.x) * smoothstep(0.0, 0.03, fc.y) * smoothstep(1.0, 0.97, fc.y)) * 0.45;
          col = mix(col, field * rows * hedge, out_ * 0.85); }
        if (uSand > 0.5) { float dune = sin(w.x * 0.012 + fbm(w * 0.003) * 6.0) * 0.5 + 0.5; col *= 0.92 + dune * 0.12; }
        // dirt tracks
        ${isLite() ? '' : `float track = smoothstep(0.012, 0.0, abs(fbm(w * 0.0012 + 3.0) - 0.5)); col = mix(col, uDry * 0.8, track * 0.6 * out_);`}
        float dist = length(vWP - cameraPosition);
        vec4 det = texture2D(map, vMapUv);
        float dfade = 1.0 - smoothstep(150.0, 1400.0, dist);
        col *= mix(vec3(1.0), det.rgb / max(0.0001, dot(det.rgb, vec3(0.333))) * 0.5 + 0.5, 0.55 * dfade);
        col *= 0.88 + 0.24 * fine * dfade;
        diffuseColor.rgb = col;`);
  };
  m.customProgramCacheKey = () => 'terrain';
  return m;
}

/** Procedural cloud deck: fBm density scrolled by wind, sun-lit tops, dark bases, distance fade. */
export function cloudLayer() {
  const u = { uTime: { value: 0 }, uCover: { value: 0.4 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: 1 }, uWind: { value: new THREE.Vector2(3, 1) } };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vWP; void main(){ vec4 wp = modelMatrix * vec4(position,1.); vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp;\n#include <logdepthbuf_vertex>\n}`,
    fragmentShader: `#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform float uTime, uCover, uAmb; uniform vec3 uSun, uSunCol; uniform vec2 uWind; varying vec3 vWP;\n${NOISE()}
      void main(){
        #include <logdepthbuf_fragment>
        vec2 p = (vWP.xz + uWind * uTime * 6.0) * 0.00018;
        float d = fbm(p) * 0.75 + fbm(p * 3.1 + 11.0) * 0.35;
        float dens = smoothstep(1.0 - uCover, 1.0 - uCover + 0.28, d);
        if (dens < 0.01) discard;
        // fake self-shadowing: sample density towards the sun
        float ds = fbm(p + uSun.xz * 0.06) * 0.75 + fbm((p + uSun.xz * 0.06) * 3.1 + 11.0) * 0.35;
        float shade = clamp(1.0 - (ds - d) * 3.0, 0.35, 1.15);
        vec3 lit = mix(vec3(0.52, 0.56, 0.62), uSunCol, clamp(uSun.y * 3.0 + 0.2, 0.0, 1.0)) * shade;
        vec3 col = mix(lit, vec3(0.38, 0.4, 0.45), smoothstep(0.6, 1.0, dens) * 0.5) * uAmb;
        float dist = length(vWP.xz - cameraPosition.xz);
        float a = dens * 0.92 * (1.0 - smoothstep(14000.0, 30000.0, dist));
        gl_FragColor = vec4(col, a);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(70000, 70000), mat); mesh.rotation.x = -Math.PI / 2; mesh.position.y = 2600; mesh.renderOrder = 5; mesh.frustumCulled = false;
  return { mesh, u };
}

/** Animated water: layered moving wave normals and fresnel-boosted sky reflection. */
export function waterPatch(m: THREE.MeshStandardMaterial, uTime: { value: number }) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP2;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP2 = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP2; uniform float uTime;\n${NOISE()}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 q = vWP2.xz;
        float e = 0.6; float t = uTime;
        float hC = fbm(q*0.05 + vec2(t*0.05, t*0.03)) + 0.5*fbm(q*0.21 - vec2(t*0.11, -t*0.07));
        float hX = fbm((q+vec2(e,0.))*0.05 + vec2(t*0.05, t*0.03)) + 0.5*fbm((q+vec2(e,0.))*0.21 - vec2(t*0.11, -t*0.07));
        float hZ = fbm((q+vec2(0.,e))*0.05 + vec2(t*0.05, t*0.03)) + 0.5*fbm((q+vec2(0.,e))*0.21 - vec2(t*0.11, -t*0.07));
        vec3 wn = normalize(vec3(-(hX-hC)*2.2, 1.0, -(hZ-hC)*2.2));
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`);
  };
  m.customProgramCacheKey = () => 'water';
}
