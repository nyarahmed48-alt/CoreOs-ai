import * as THREE from 'three';
import { canvasTexture } from './materials';

const soft = canvasTexture(64, 64, (g) => { const d = g.createRadialGradient(32, 32, 0, 32, 32, 32); d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(0.4, 'rgba(255,255,255,.45)'); d.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = d; g.fillRect(0, 0, 64, 64); }, false);

/** One pooled point-sprite system. */
class Particles {
  points: THREE.Points; private pos: Float32Array; private col: Float32Array; private vel: Float32Array; private life: Float32Array; private max: Float32Array; private size: Float32Array; private next = 0; private live = 0;
  constructor(private n: number, additive: boolean, private grow: number, private gravity: number, private drag: number, tex: THREE.Texture | null = soft) {
    this.pos = new Float32Array(n * 3).fill(-999); this.col = new Float32Array(n * 4); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.size = new Float32Array(n);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('psize', new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { map: { value: tex }, h: { value: 800 } },
      vertexShader: 'attribute vec4 pcolor; attribute float psize; varying vec4 vc; uniform float h; void main(){ vc=pcolor; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=clamp(psize*h/max(.05,-mv.z),0.,260.); }',
      fragmentShader: 'uniform sampler2D map; varying vec4 vc; void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vc.rgb, vc.a*t.a); if(gl_FragColor.a<.004) discard; }' });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; this.points.visible = false;
  }
  emit(p: THREE.Vector3, v: [number, number, number], life: number, size: number, c: [number, number, number, number]) { const i = this.next; this.next = (i + 1) % this.n; this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set(v, i * 3); this.col.set(c, i * 4); this.life[i] = this.max[i] = life; this.size[i] = size; this.live = this.n; }
  update(dt: number, height: number) {
    this.points.visible = this.live > 0; if (!this.live) return; let any = 0; (this.points.material as THREE.ShaderMaterial).uniforms.h.value = height;
    for (let i = 0; i < this.n; i++) { if (this.life[i] <= 0) continue; this.life[i] -= dt; any++; const k = i * 3; if (this.life[i] <= 0) { this.pos[k + 1] = -999; this.col[i * 4 + 3] = 0; continue; } const d = Math.exp(-this.drag * dt); this.vel[k] *= d; this.vel[k + 1] = this.vel[k + 1] * d - this.gravity * dt; this.vel[k + 2] *= d; for (let j = 0; j < 3; j++) this.pos[k + j] += this.vel[k + j] * dt; this.size[i] += this.grow * dt; this.col[i * 4 + 3] *= Math.min(1, 1 - (dt / this.max[i]) * (this.gravity > 1 ? 0.6 : 1.6)); }
    this.live = any; for (const a of ['position', 'pcolor', 'psize']) this.points.geometry.attributes[a].needsUpdate = true;
  }
}

export class Effects {
  group = new THREE.Group(); smoke = new Particles(260, false, 0.55, -0.25, 0.5); sparks = new Particles(420, true, 0, 9.81, 0.25); dust: THREE.Points; beams = new THREE.Group(); private beamMat: THREE.ShaderMaterial; private emitT = 0;
  constructor() {
    this.group.add(this.smoke.points, this.sparks.points, this.beams);
    const n = 700, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = Math.random() * 6 - 3; p[i * 3 + 1] = Math.random() * 8; p[i * 3 + 2] = Math.random() * 3 - 2.8; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); this.dust = new THREE.Points(g, new THREE.PointsMaterial({ map: soft, size: 0.014, transparent: true, opacity: 0.35, depthWrite: false, color: 0xffe9c4, blending: THREE.AdditiveBlending })); this.dust.frustumCulled = false; this.group.add(this.dust);
    // light shafts below the shaft lamps
    this.beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 1 } }, vertexShader: 'varying vec2 vu; varying vec3 vn; varying vec3 vv; void main(){ vu=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vn=normalMatrix*normal; vv=-mv.xyz; gl_Position=projectionMatrix*mv; }', fragmentShader: 'uniform float k; varying vec2 vu; varying vec3 vn; varying vec3 vv; void main(){ float e=pow(abs(dot(normalize(vn),normalize(vv))),1.6); float near=smoothstep(.2,1.6,length(vv)); gl_FragColor=vec4(vec3(1.,.82,.55)*k*e*near*pow(vu.y,2.2)*.11,1.); }' });
    const cone = new THREE.ConeGeometry(0.85, 2.9, 20, 1, true).translate(0, -1.45, 0); for (const cx of [-1.45, 1.45]) for (let y = 1.8; y < 42.5; y += 3.5) { const m = new THREE.Mesh(cone, this.beamMat); m.position.set(cx + (cx < 0 ? -1.05 : -1.05), y + 0.2, -0.5); m.rotation.z = 0.28; this.beams.add(m); }
  }
  spark(p: THREE.Vector3, n: number, up = 1) { for (let i = 0; i < n; i++) this.sparks.emit(p, [(Math.random() - 0.5) * 3, up * (1 + Math.random() * 3.5), (Math.random() - 0.5) * 3], 0.35 + Math.random() * 0.7, 0.016 + Math.random() * 0.014, [6, 2.6 + Math.random() * 1.6, 0.7, 1]); }
  puff(p: THREE.Vector3, dark: number, n = 1, size = 0.22) { for (let i = 0; i < n; i++) { const c = 0.5 - dark * 0.42; this.smoke.emit(p, [(Math.random() - 0.3) * 0.5, 1.1 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4], 3.2 + Math.random() * 2, size, [c, c, c, 0.14 + dark * 0.3]); } }
  update(dt: number, cam: THREE.Vector3, o: { exhaust: THREE.Vector3; smoke: number; shaftLight: number; height: number; inShaft: boolean }) {
    this.emitT += dt * (o.smoke > 0.03 ? 6 + o.smoke * 26 : 0); while (this.emitT > 1) { this.emitT--; this.puff(o.exhaust, Math.min(1, o.smoke), 1); }
    this.smoke.update(dt, o.height); this.sparks.update(dt, o.height); this.beamMat.uniforms.k.value = o.shaftLight; this.beams.visible = o.shaftLight > 0.02 && o.inShaft;
    this.dust.visible = o.inShaft && o.shaftLight > 0.02; const a = this.dust.geometry.attributes.position as THREE.BufferAttribute; if (this.dust.visible) { for (let i = 0; i < a.count; i++) { let y = a.getY(i) - dt * (0.02 + (i % 7) * 0.006); const lo = cam.y - 4; if (y < lo) y += 8; if (y > lo + 8) y -= 8 * Math.ceil((y - lo - 8) / 8); a.setY(i, y); a.setX(i, a.getX(i) + Math.sin(y * 3 + i) * dt * 0.015); } a.needsUpdate = true; }
  }
}
