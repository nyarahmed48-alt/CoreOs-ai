import * as THREE from 'three';

export interface EmitOpts {
  x: number; y: number; z: number; vx?: number; vy?: number; vz?: number;
  life: number; size0: number; size1: number;
  r: number; g: number; b: number; a?: number; r1?: number; g1?: number; b1?: number; a1?: number;
  drag?: number; buoy?: number; grav?: number; spin?: number; wind?: number; fadeIn?: number;
  /** vertical stretch (flame tongues); stretched particles stay upright */ stretch?: number;
}

/**
 * Pooled camera-facing billboard particles drawn as ONE instanced draw call.
 * Ring-buffer allocation: no garbage, no free-list bookkeeping; oldest particles are recycled first.
 */
export class Particles {
  mesh: THREE.Mesh; cap: number; private cur = 0;
  private P: Float32Array; private V: Float32Array; private L: Float32Array; // life, max
  private S: Float32Array; private C0: Float32Array; private C1: Float32Array; private PH: Float32Array; // drag,buoy,grav,wind,spin,fadeIn
  private iPos: THREE.InstancedBufferAttribute; private iCol: THREE.InstancedBufferAttribute; private iSize: THREE.InstancedBufferAttribute; private iRot: THREE.InstancedBufferAttribute; private iStr: THREE.InstancedBufferAttribute;
  uniforms: { map: { value: THREE.Texture }; uLight: { value: THREE.Color }; uFogColor: { value: THREE.Color }; uFogDensity: { value: number } };
  alive = 0; private high = 0;

  constructor(cap: number, tex: THREE.Texture, additive: boolean) {
    this.cap = cap;
    const g = new THREE.InstancedBufferGeometry(); const base = new THREE.PlaneGeometry(1, 1);
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    const mk = (n: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.iPos = mk(3); this.iCol = mk(4); this.iSize = mk(1); this.iRot = mk(1); this.iStr = mk(1); (this.iStr.array as Float32Array).fill(1);
    g.setAttribute('iPos', this.iPos); g.setAttribute('iCol', this.iCol); g.setAttribute('iSize', this.iSize); g.setAttribute('iRot', this.iRot); g.setAttribute('iStr', this.iStr);
    g.instanceCount = cap;
    this.P = new Float32Array(cap * 3); this.V = new Float32Array(cap * 3); this.L = new Float32Array(cap * 2); this.S = new Float32Array(cap * 2);
    this.C0 = new Float32Array(cap * 4); this.C1 = new Float32Array(cap * 4); this.PH = new Float32Array(cap * 6);
    this.uniforms = { map: { value: tex }, uLight: { value: new THREE.Color(1, 1, 1) }, uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec3 iPos; attribute vec4 iCol; attribute float iSize; attribute float iRot; attribute float iStr;
        varying vec2 vUv; varying vec4 vCol; varying float vFog;
        uniform float uFogDensity;
        void main(){
          vUv = uv; vCol = iCol;
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          float c = cos(iRot), s = sin(iRot);
          vec2 q = position.xy * vec2(1.0, iStr) + vec2(0.0, (iStr - 1.0) * 0.35);
          vec2 p = vec2(c*q.x - s*q.y, s*q.x + c*q.y) * iSize;
          mv.xy += p;
          float d = -mv.z;
          vCol.a *= smoothstep(0.7, 3.0, d / max(iSize, 0.5)) / (1.0 + iSize / 70.0);
          vFog = 1.0 - exp(-uFogDensity*uFogDensity*d*d);
          gl_Position = projectionMatrix * mv;
          if (iSize <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: additive ? `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D map; varying vec2 vUv; varying vec4 vCol; varying float vFog;
        void main(){ 
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(map, vUv); float a = t.a * vCol.a * (1.0 - vFog) * 0.62; gl_FragColor = vec4(vCol.rgb * t.rgb * a, a); }`
        : `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D map; uniform vec3 uLight; uniform vec3 uFogColor; varying vec2 vUv; varying vec4 vCol; varying float vFog;
        void main(){
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(map, vUv); vec3 col = vCol.rgb * uLight * (0.6 + 0.35 * (1.0 - vUv.y));
          col = mix(col, uFogColor, vFog); gl_FragColor = vec4(col, t.a * vCol.a); }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 11 : 10;
  }

  emit(o: EmitOpts) {
    const i = this.cur; this.cur = (this.cur + 1) % this.cap; if (i + 1 > this.high) this.high = i + 1;
    const i3 = i * 3, i4 = i * 4, i6 = i * 6;
    this.P[i3] = o.x; this.P[i3 + 1] = o.y; this.P[i3 + 2] = o.z;
    this.V[i3] = o.vx ?? 0; this.V[i3 + 1] = o.vy ?? 0; this.V[i3 + 2] = o.vz ?? 0;
    this.L[i * 2] = 0; this.L[i * 2 + 1] = o.life; this.S[i * 2] = o.size0; this.S[i * 2 + 1] = o.size1;
    this.C0[i4] = o.r; this.C0[i4 + 1] = o.g; this.C0[i4 + 2] = o.b; this.C0[i4 + 3] = o.a ?? 1;
    this.C1[i4] = o.r1 ?? o.r; this.C1[i4 + 1] = o.g1 ?? o.g; this.C1[i4 + 2] = o.b1 ?? o.b; this.C1[i4 + 3] = o.a1 ?? 0;
    this.PH[i6] = o.drag ?? 0; this.PH[i6 + 1] = o.buoy ?? 0; this.PH[i6 + 2] = o.grav ?? 0; this.PH[i6 + 3] = o.wind ?? 1; this.PH[i6 + 4] = o.spin ?? (Math.random() - 0.5); this.PH[i6 + 5] = o.fadeIn ?? 0.08;
    const st = o.stretch ?? 1; (this.iStr.array as Float32Array)[i] = st;
    if (st > 1.05) { this.iRot.array[i] = (Math.random() - 0.5) * 0.25; this.PH[i6 + 4] = (Math.random() - 0.5) * 0.3; } else this.iRot.array[i] = Math.random() * 6.28;
  }

  update(dt: number, wx: number, wz: number) {
    const P = this.P, V = this.V, L = this.L, S = this.S, C0 = this.C0, C1 = this.C1, PH = this.PH;
    const pos = this.iPos.array as Float32Array, col = this.iCol.array as Float32Array, size = this.iSize.array as Float32Array, rot = this.iRot.array as Float32Array;
    let alive = 0;
    for (let i = 0; i < this.high; i++) {
      const life = L[i * 2], max = L[i * 2 + 1];
      if (life >= max) { size[i] = 0; continue; }
      const nl = life + dt; L[i * 2] = nl; const t = nl / max;
      if (t >= 1) { size[i] = 0; continue; }
      alive++;
      const i3 = i * 3, i4 = i * 4, i6 = i * 6;
      const drag = Math.exp(-PH[i6] * dt), w = PH[i6 + 3];
      V[i3] = (V[i3] - wx * w) * drag + wx * w; V[i3 + 2] = (V[i3 + 2] - wz * w) * drag + wz * w;
      V[i3 + 1] = V[i3 + 1] * drag + (PH[i6 + 1] - PH[i6 + 2] * 9.81) * dt;
      P[i3] += V[i3] * dt; P[i3 + 1] += V[i3 + 1] * dt; P[i3 + 2] += V[i3 + 2] * dt;
      if (P[i3 + 1] < 0.2 && PH[i6 + 2] > 0) { P[i3 + 1] = 0.2; V[i3 + 1] *= -0.3; V[i3] *= 0.5; V[i3 + 2] *= 0.5; }
      pos[i3] = P[i3]; pos[i3 + 1] = P[i3 + 1]; pos[i3 + 2] = P[i3 + 2];
      size[i] = S[i * 2] + (S[i * 2 + 1] - S[i * 2]) * Math.sqrt(t);
      const fi = PH[i6 + 5]; const fade = fi > 0 ? Math.min(1, t / fi) : 1;
      col[i4] = C0[i4] + (C1[i4] - C0[i4]) * t; col[i4 + 1] = C0[i4 + 1] + (C1[i4 + 1] - C0[i4 + 1]) * t; col[i4 + 2] = C0[i4 + 2] + (C1[i4 + 2] - C0[i4 + 2]) * t;
      col[i4 + 3] = (C0[i4 + 3] + (C1[i4 + 3] - C0[i4 + 3]) * t) * fade;
      rot[i] += PH[i6 + 4] * dt * 0.6;
    }
    this.alive = alive;
    this.iPos.needsUpdate = this.iCol.needsUpdate = this.iSize.needsUpdate = this.iRot.needsUpdate = this.iStr.needsUpdate = true;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.high;
  }
}
