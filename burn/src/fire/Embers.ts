import * as THREE from 'three/webgpu';
import { T, type N } from '../core/tsl';
import type { FluidSim } from './FluidSim';
import { BB_MIN, BB_MAX } from '../core/blackbody';

const { Fn, If, vec2, vec3, vec4, float, int, uint, uniform, instancedArray, instanceIndex, hash, texture, texture3D, max, min, mix, clamp, select, smoothstep, length, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, exp, floor, normalize } = T;

/** Sparks carried by the simulated air: they swirl, cool from yellow to red to grey, bounce and settle. */
export class Embers {
  readonly mesh: THREE.Mesh; rate = uniform(1); private dt = uniform(0); private seed = uniform(0); private nsrc = uniform(0, 'uint'); private wind = uniform(new THREE.Vector3()); private ground = uniform(0);
  private burst = uniform(new THREE.Vector4(0, 0, 0, 0)); private upd: any; private t = uniform(0); scale = uniform(1);

  constructor(readonly count: number, sim: FluidSim | null, srcA: N, srcB: N, noise: THREE.Data3DTexture, lut: THREE.DataTexture) {
    const pos = instancedArray(count, 'vec4'), vel = instancedArray(count, 'vec4');
    this.upd = Fn(() => {
      const p = pos.element(instanceIndex), v = vel.element(instanceIndex), id = float(instanceIndex);
      const h = (k: number) => hash(id.mul(1.37).add(this.seed.mul(91.7)).add(k * 173.3));
      If(p.w.lessThanEqual(0), () => {
        const isB = h(1).lessThan(this.burst.w).toVar();
        const si = int(min(floor(h(2).mul(float(this.nsrc))), float(max(this.nsrc, uint(1))).sub(1)));
        const A = srcA.element(si).toVar(), B = srcB.element(si).toVar();
        const go = this.nsrc.greaterThan(0).and(h(3).lessThan(B.x.mul(this.rate).mul(this.dt).mul(1.35)));
        If(go.or(isB), () => {
          const o = select(isB, this.burst.xyz, A.xyz), a = h(4).mul(6.283), s = select(isB, h(5).mul(1.9).add(0.4), h(5).mul(0.5).add(0.05));
          p.assign(vec4(o.add(vec3(h(6), h(7), h(8)).sub(0.5).mul(0.05)), mix(1.1, 5.2, h(9).mul(h(9)))));
          v.assign(vec4(T.cos(a).mul(s), h(10).mul(1.7).add(select(isB, 1.3, 0.5)), T.sin(a).mul(s), 1));
        });
      }).Else(() => {
        const air = this.wind.toVar();
        const c1 = texture3D(noise, p.xyz.mul(0.7).add(this.t.mul(0.05)), 0).xyz.sub(0.5), c2 = texture3D(noise, p.xyz.mul(2.2).sub(this.t.mul(0.09)), 0).xyz.sub(0.5);
        air.addAssign(c1.mul(2.6).add(c2.mul(1.5)));
        if (sim) {
          const u = p.xyz.sub(sim.uOrigin).div(sim.uSize), ins = u.x.greaterThan(0).and(u.x.lessThan(1)).and(u.y.lessThan(1)).and(u.z.greaterThan(0)).and(u.z.lessThan(1));
          air.assign(select(ins, texture3D(sim.velocity, u, 0).xyz.add(c2.mul(1.6)), air));
        } else air.y.addAssign(v.w.mul(2.4));
        const heavy = hash(id.mul(3.1)).toVar(), drag = mix(5.5, 1.6, heavy);
        v.xyz.addAssign(air.sub(v.xyz).mul(float(1).sub(exp(this.dt.mul(drag).negate()))));
        v.y.subAssign(this.dt.mul(mix(0.7, 4.5, heavy)));
        p.xyz.addAssign(v.xyz.mul(this.dt));
        If(p.y.lessThan(this.ground.add(0.012)), () => { p.y.assign(this.ground.add(0.012)); v.assign(vec4(v.x.mul(0.45), v.y.abs().mul(0.32), v.z.mul(0.45), v.w)); });
        v.w.mulAssign(exp(this.dt.mul(mix(-0.75, -0.3, heavy)).mul(length(v.xyz.sub(air)).mul(0.12).add(1))));
        p.w.subAssign(this.dt);
      });
    })().compute(count).setName('Embers');

    const m = new THREE.NodeMaterial(); m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.blending = THREE.NormalBlending;
    const P = pos.element(instanceIndex), V = vel.element(instanceIndex), id = float(instanceIndex);
    m.vertexNode = Fn(() => {
      const vp = cameraViewMatrix.mul(vec4(P.xyz, 1)).toVar(), vv = cameraViewMatrix.mul(vec4(V.xyz, 0)).xyz;
      const d = max(vp.z.negate(), 0.05), close = smoothstep(0, 1.6, d), sz = max(hash(id.mul(7.7)).mul(0.0026).add(0.0016).mul(this.scale).mul(close), d.mul(0.00072));
      const dir = normalize(vv.xy.add(vec2(1e-4, 1e-4))), st = min(length(vv.xy).mul(0.009), 0.032).mul(close.mul(0.8).add(0.2)).add(sz);
      const q = positionGeometry.xy;
      vp.xy.addAssign(dir.mul(q.y.mul(st)).add(vec2(dir.y.negate(), dir.x).mul(q.x.mul(sz))));
      const off = select(P.w.greaterThan(0), vec4(0), vec4(0, 0, 5, 0));
      return cameraProjectionMatrix.mul(vp).add(off);
    })();
    const q = positionGeometry.xy.toVarying(), tw = V.w.toVarying(), life = P.w.toVarying();
    const twinkle = hash(id.add(floor(this.t.mul(24)))).mul(0.5).add(0.6).toVarying();
    const K = mix(980, 2050, clamp(tw, 0, 1)), hot = smoothstep(0.16, 0.42, tw);
    const col = texture(lut, vec2(K.sub(BB_MIN).div(BB_MAX - BB_MIN), 0.5)).rgb.mul(26).mul(hot).mul(twinkle).add(vec3(0.05).mul(hot.oneMinus()));
    const a = smoothstep(1, 0.25, length(q)).mul(smoothstep(0, 0.35, life)).mul(mix(0.5, 1, hot));
    m.fragmentNode = vec4(col, a);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); (this.mesh as any).count = count; this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.name = 'Embers';
  }

  pop(p: THREE.Vector3, strength: number) { this.burst.value.set(p.x, p.y, p.z, Math.max(this.burst.value.w, 0.012 * strength)); }

  update(renderer: THREE.WebGPURenderer, dt: number, sources: number, wind: THREE.Vector3) {
    this.dt.value = Math.min(dt, 1 / 20); this.t.value += dt; this.seed.value = Math.random() * 100; this.nsrc.value = sources; this.wind.value.copy(wind);
    renderer.compute(this.upd); this.burst.value.w = 0;
  }
}
