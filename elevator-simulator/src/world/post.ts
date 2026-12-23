import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
/** Scene → ambient occlusion and heat shimmer → restrained bloom → tone mapping. */
export class Post {
  private scene: THREE.WebGLRenderTarget; private work: THREE.WebGLRenderTarget; private aoRT: THREE.WebGLRenderTarget; private bloom: UnrealBloomPass; private out = new OutputPass(); private ao: FullScreenQuad; private comp: FullScreenQuad; heat: { p: THREE.Vector3; k: number; r: number }[] = []; private v = new THREE.Vector3();
  constructor(private r: THREE.WebGLRenderer, w: number, h: number, samples: number) {
    const o = { type: THREE.HalfFloatType, samples }; this.scene = new THREE.WebGLRenderTarget(w, h, { ...o, depthTexture: new THREE.DepthTexture(w, h) }); this.work = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }); this.aoRT = new THREE.WebGLRenderTarget(w >> 1, h >> 1);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w >> 1, h >> 1), 0.12, 0.4, 1.15); this.out.renderToScreen = true;
    this.ao = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { d: { value: this.scene.depthTexture }, ip: { value: new THREE.Matrix4() }, pj: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2(1 / w, 1 / h) } }, vertexShader: vs, fragmentShader: `
      varying vec2 vUv; uniform sampler2D d; uniform mat4 ip, pj; uniform vec2 px;
      vec3 P(vec2 u){ u=(floor(u/px+.25)+.5)*px; vec4 q=ip*vec4(u*2.-1., texture2D(d,u).x*2.-1., 1.); return q.xyz/q.w; }
      float H(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec3 p=P(vUv); if(-p.z>60.){ gl_FragColor=vec4(1.); return; }
        vec3 r=P(vUv+vec2(px.x,0.))-p, l=p-P(vUv-vec2(px.x,0.)), t=P(vUv+vec2(0.,px.y))-p, b=p-P(vUv-vec2(0.,px.y));
        vec3 dx=abs(r.z)<abs(l.z)?r:l, dy=abs(t.z)<abs(b.z)?t:b; vec3 n=normalize(cross(dx,dy));
        float R=.3, rad=min(.12, R*pj[1][1]/(-p.z)*.5), a0=H(gl_FragCoord.xy)*6.283, o=0.;
        for(int i=0;i<12;i++){ float f=(float(i)+.5)/12., a=a0+float(i)*2.39996; vec3 q=P(vUv+vec2(cos(a)*px.x/px.y,sin(a))*rad*sqrt(f)); vec3 v=q-p; float m=dot(v,v); o+=max(0.,dot(v,n)-.02-.004*-p.z)/(m+.02)*smoothstep(R*R*2.,0.,m)*.34; }
        gl_FragColor=vec4(vec3(clamp(1.-o*.55,.4,1.)),1.); }` }));
    this.comp = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { c: { value: this.scene.texture }, a: { value: this.aoRT.texture }, px: { value: new THREE.Vector2(2 / w, 2 / h) }, useAO: { value: 1 }, t: { value: 0 }, ht: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) } }, vertexShader: vs, fragmentShader: `
      varying vec2 vUv; uniform sampler2D c,a; uniform vec2 px; uniform float useAO,t; uniform vec4 ht[4];
      void main(){ vec2 u=vUv; for(int i=0;i<4;i++){ vec4 h=ht[i]; if(h.w<=0.) continue; vec2 q=(vUv-h.xy)*vec2(px.y/px.x,1.)/h.z; q.y=q.y*.6-.35; float m=smoothstep(1.,.1,length(q))*h.w; u+=m*.0007*vec2(sin(vUv.y*170.-t*9.)+sin(vUv.y*83.-t*6.+vUv.x*60.),cos(vUv.y*120.-t*8.)); }
        vec3 s=texture2D(c,u).rgb; if(useAO>.5){ float o=0.; for(int y=-1;y<=2;y++)for(int x=-1;x<=2;x++) o+=texture2D(a,u+(vec2(x,y)-.5)*px).r; s*=mix(vec3(1.),vec3(o/16.),.75); } gl_FragColor=vec4(s,1.); }` }));
  }
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, useAO: boolean, time: number) {
    const { r } = this; r.setRenderTarget(this.scene); r.clear(); r.render(scene, cam); const clip = r.clippingPlanes; r.clippingPlanes = [];
    const u = (this.comp.material as THREE.ShaderMaterial).uniforms; u.useAO.value = useAO ? 1 : 0; u.t.value = time;
    for (let i = 0; i < 4; i++) { const h = this.heat[i], q = u.ht.value[i] as THREE.Vector4; if (!h || h.k <= 0.01) { q.w = 0; continue; } this.v.copy(h.p).project(cam); const d = h.p.distanceTo(cam.position); q.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5, h.r / d, this.v.z < 1 && d < 14 ? Math.min(1, h.k) : 0); }
    if (useAO) { const a = (this.ao.material as THREE.ShaderMaterial).uniforms; a.ip.value.copy(cam.projectionMatrixInverse); a.pj.value.copy(cam.projectionMatrix); r.setRenderTarget(this.aoRT); this.ao.render(r); }
    r.setRenderTarget(this.work); this.comp.render(r); this.bloom.render(r, this.scene, this.work, 0, false); r.setRenderTarget(null); this.out.render(r, this.scene, this.work, 0, false); r.clippingPlanes = clip;
  }
  setSize(w: number, h: number) { this.scene.setSize(w, h); this.work.setSize(w, h); this.aoRT.setSize(w >> 1, h >> 1); this.bloom.setSize(w >> 1, h >> 1); (this.ao.material as THREE.ShaderMaterial).uniforms.px.value.set(1 / w, 1 / h); (this.comp.material as THREE.ShaderMaterial).uniforms.px.value.set(2 / w, 2 / h); }
  dispose() { this.scene.dispose(); this.work.dispose(); this.aoRT.dispose(); this.bloom.dispose(); }
}
