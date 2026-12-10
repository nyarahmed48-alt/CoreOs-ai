// Animated sea: Gerstner-style vertex swell + two scrolling procedural normal maps, fresnel-ish PBR look.
import * as THREE from 'three';

function normalTex(seed) {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d');
  const h = new Float32Array(N * N); let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const waves = Array.from({ length: 24 }, () => ({ kx: Math.round((rnd() - 0.5) * 24), kz: Math.round((rnd() - 0.5) * 24), p: rnd() * 6.28, a: 0.4 + rnd() }));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let v = 0; for (const w of waves) v += w.a * Math.sin((w.kx * i + w.kz * j) / N * Math.PI * 2 + w.p) / Math.max(1, Math.hypot(w.kx, w.kz) * 0.3);
    h[j * N + i] = v;
  }
  const img = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = h[j * N + (i + 1) % N] - h[j * N + (i + N - 1) % N], dz = h[((j + 1) % N) * N + i] - h[((j + N - 1) % N) * N + i];
    const nx = -dx * 0.9, nz = -dz * 0.9, l = Math.hypot(nx, nz, 1), k = (j * N + i) * 4;
    img.data[k] = (nx / l * 0.5 + 0.5) * 255; img.data[k + 1] = (nz / l * 0.5 + 0.5) * 255; img.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

export function makeSea(w, d) {
  const geo = new THREE.PlaneGeometry(w, d, 220, 90).rotateX(-Math.PI / 2);
  const n1 = normalTex(7), n2 = normalTex(91);
  n1.repeat.set(w / 38, d / 38); n2.repeat.set(w / 17, d / 17);
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x0f3a52, roughness: 0.06, metalness: 0.0, normalMap: n1, normalScale: new THREE.Vector2(0.9, 0.9),
    clearcoat: 1, clearcoatRoughness: 0.03, clearcoatNormalMap: n2, clearcoatNormalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 1.4, transparent: true, opacity: 0.94 });
  const U = { uT: { value: 0 } };
  mat.onBeforeCompile = sh => {
    sh.uniforms.uT = U.uT;
    sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
      float sw = sin(wp.x * 0.021 + wp.z * 0.034 + uT * 0.9) * 0.55 + sin(wp.x * 0.057 - wp.z * 0.019 + uT * 1.4) * 0.25 + sin(wp.z * 0.11 + uT * 2.1) * 0.08;
      transformed.y += sw * smoothstep(0.0, 120.0, position.z + ${(d / 2).toFixed(1)});`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.update = t => { U.uT.value = t; n1.offset.set(t * 0.006, t * 0.011); n2.offset.set(-t * 0.013, t * 0.007); };
  return mesh;
}

// Rain splashes: short-lived points on the ground around the camera.
export function makeSplashes(n = 260) {
  const g = new THREE.BufferGeometry(), a = new Float32Array(n * 3);
  g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  x.strokeStyle = 'rgba(220,230,240,0.9)'; x.lineWidth = 2; x.beginPath(); x.ellipse(16, 20, 12, 5, 0, 0, Math.PI * 2); x.stroke();
  x.fillStyle = 'rgba(230,240,250,0.8)'; x.fillRect(15, 6, 2, 9);
  const m = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.35, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.7 }));
  m.frustumCulled = false;
  m.userData.update = (cx, cz, wet) => {
    const k = Math.floor(n * wet); g.setDrawRange(0, k);
    for (let i = 0; i < k; i++) if (Math.random() < 0.35) { a[i * 3] = cx + (Math.random() - 0.5) * 36; a[i * 3 + 1] = 0.06; a[i * 3 + 2] = cz + (Math.random() - 0.5) * 36; }
    g.attributes.position.needsUpdate = true; m.visible = k > 5;
  };
  return m;
}
