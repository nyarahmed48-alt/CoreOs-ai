import * as THREE from 'three/webgpu';
import { T, type N } from '../core/tsl';

const {
  Fn, If, Loop, vec3, vec4, ivec3, int, uint, float, instanceIndex, uniform, uniformArray, instancedArray,
  texture3D, textureStore, atomicAdd, atomicLoad, atomicStore, clamp, max, min, exp, pow, cross, length, dot, mix,
  select, smoothstep, abs, floor,
} = T;

export const MAX_SOURCES = 1024;
export const MAX_SOLIDS = 24;

export interface SolidPrim { center: THREE.Vector3; axis: THREE.Vector3; radius: number; half: number }
export interface SimGrid { nx: number; ny: number; nz: number; iterations: number }

/**
 * Eulerian gas solver on a uniform grid that can be moved and scaled in the world.
 *
 * scalar = (temperature, flame gas, smoke, soot)   velocity = (m/s xyz, fuel kind)
 *
 * "Flame gas" is a reaction coordinate: burning surface cells inject it at 1, it reacts
 * away faster where it is diluted, and what is left is what glows. That gives tongues
 * that pinch off and vanish without any scripted motion. Each step:
 *   splat sources -> advect + react + buoyancy -> curl -> confine -> pressure -> project
 */
export class FluidSim {
  readonly grid: SimGrid;
  readonly count: number;
  readonly scalar: THREE.Storage3DTexture;
  readonly velocity: THREE.Storage3DTexture;
  readonly light: THREE.Storage3DTexture;

  readonly uOrigin = uniform(new THREE.Vector3());
  readonly uH = uniform(0.06);
  readonly uSize = uniform(new THREE.Vector3(1, 1, 1));
  readonly uWind = uniform(new THREE.Vector3());
  readonly uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  readonly uSmokeSigma = uniform(9);
  /** Flame lifetime in seconds: longer = taller flames for the same heat. */
  readonly uTau = uniform(0.5);
  readonly uBuoyancy = uniform(11.5);
  readonly uTurb = uniform(25);
  readonly uConfine = uniform(10);
  private uDt = uniform(1 / 60);
  private uTime = uniform(0);
  private uSolids = uniform(0, 'int');

  readonly sourceA: N;
  readonly sourceB: N;
  sourceCount = 0;
  private solidA: THREE.Vector4[]; private solidB: THREE.Vector4[];
  private solidsDirty = true;
  private passes: Record<string, any> = {};
  private textures: THREE.Texture[] = [];

  constructor(grid: SimGrid, noise: THREE.Data3DTexture) {
    this.grid = grid;
    const { nx, ny, nz } = grid;
    this.count = nx * ny * nz;
    const tex = (x: number, y: number, z: number) => {
      const t = new THREE.Storage3DTexture(x, y, z);
      t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType;
      t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
      this.textures.push(t); return t;
    };
    const velA = tex(nx, ny, nz), velB = tex(nx, ny, nz), velC = tex(nx, ny, nz), curlT = tex(nx, ny, nz);
    const scA = tex(nx, ny, nz), scB = tex(nx, ny, nz);
    const lx = nx >> 1, ly = ny >> 1, lz = nz >> 1;
    const liA = tex(lx, ly, lz), liB = tex(lx, ly, lz);
    this.velocity = velC; this.scalar = scA; this.light = liA;

    const pressure = instancedArray(this.count, 'float'), divergence = instancedArray(this.count, 'float');
    const solid = instancedArray(this.count, 'float');
    const emit = instancedArray(this.count * 4, 'uint').toAtomic();
    this.sourceA = instancedArray(new Float32Array(MAX_SOURCES * 4), 'vec4');
    this.sourceB = instancedArray(new Float32Array(MAX_SOURCES * 4), 'vec4');
    this.solidA = Array.from({ length: MAX_SOLIDS }, () => new THREE.Vector4());
    this.solidB = Array.from({ length: MAX_SOLIDS }, () => new THREE.Vector4());
    const sA = uniformArray(this.solidA, 'vec4'), sB = uniformArray(this.solidB, 'vec4');

    const { uDt, uH, uOrigin, uTime, uWind, uTau } = this;
    const dims = vec3(nx, ny, nz), texel = vec3(1 / nx, 1 / ny, 1 / nz);
    const coordOf = (i: N) => ivec3(i.mod(nx), i.div(nx).mod(ny), i.div(nx * ny));
    const idx = (x: N, y: N, z: N) => x.add(y.mul(nx)).add(z.mul(nx * ny));
    const load = (t: THREE.Texture, c: N) => texture3D(t, vec3(c).add(0.5).mul(texel), 0);
    const samp = (t: THREE.Texture, p: N) => texture3D(t, p.mul(texel), 0);
    const X = ivec3(1, 0, 0), Y = ivec3(0, 1, 0), Z = ivec3(0, 0, 1);

    // --- obstacles -------------------------------------------------------------
    this.passes.solids = Fn(() => {
      const c = coordOf(int(instanceIndex)).toVar();
      const wp = vec3(c).add(0.5).mul(uH).add(uOrigin).toVar();
      const s = float(0).toVar();
      Loop({ start: int(0), end: this.uSolids, type: 'int' }, ({ i }: N) => {
        const A = sA.element(i), B = sB.element(i);
        const d = wp.sub(A.xyz), t = dot(d, B.xyz);
        const r = length(d.sub(B.xyz.mul(t)));
        s.assign(select(abs(t).lessThan(B.w).and(r.lessThan(A.w)), 1, s));
      });
      solid.element(instanceIndex).assign(s);
    })().compute(this.count);

    // --- sources ---------------------------------------------------------------
    const FX = 2048;
    this.passes.splat = Fn(() => {
      const i = int(instanceIndex), si = i.div(27), k = i.mod(27);
      const A = this.sourceA.element(si).toVar(), B = this.sourceB.element(si).toVar();
      const g = A.xyz.sub(uOrigin).div(uH).toVar();
      const cell = ivec3(floor(g)).add(ivec3(k.mod(3), k.div(3).mod(3), k.div(9)).sub(1)).toVar();
      const inside = cell.x.greaterThanEqual(0).and(cell.y.greaterThanEqual(0)).and(cell.z.greaterThanEqual(0))
        .and(cell.x.lessThan(nx)).and(cell.y.lessThan(ny)).and(cell.z.lessThan(nz));
      If(inside.and(A.w.greaterThan(0)), () => {
        const d = length(vec3(cell).add(0.5).sub(g)).mul(uH).div(A.w);
        const w = clamp(float(1.25).sub(d), 0, 1).toVar();
        const at = idx(cell.x, cell.y, cell.z).mul(4).toVar();
        const put = (o: number, v: N) => atomicAdd(emit.element(at.add(o)), uint(clamp(v.mul(w).mul(FX), 0, FX * 8)));
        put(0, B.x); put(1, B.y); put(2, B.y.mul(B.z)); put(3, B.x.mul(B.w));
      });
    })().compute(MAX_SOURCES * 27);

    // --- advection, combustion, buoyancy ---------------------------------------
    this.passes.advect = Fn(() => {
      const ii = int(instanceIndex), c = coordOf(ii).toVar(), p = vec3(c).add(0.5).toVar();
      const k = uDt.div(uH).toVar();
      const v0 = load(velC, c).xyz;
      const vm = samp(velC, p.sub(v0.mul(k).mul(0.5))).xyz;
      const back = p.sub(vm.mul(k)).toVar();
      const v = samp(velC, back).toVar(), s = samp(scA, back).toVar();
      // nothing but clean air enters through the open sides
      const inside = back.x.greaterThan(0).and(back.x.lessThan(nx)).and(back.z.greaterThan(0)).and(back.z.lessThan(nz)).and(back.y.lessThan(ny));
      s.assign(select(inside, s, vec4(0)));

      const e0 = ii.mul(4);
      const take = (o: number) => { const a = emit.element(e0.add(o)); const r = float(atomicLoad(a)).div(FX).toVar(); atomicStore(a, uint(0)); return r; };
      const eY = take(0), eS = take(1), eK = take(2), eQ = take(3);

      const Tm = s.x.toVar(), Yf = s.y.toVar(), S = s.z.toVar(), K = s.w.toVar(), kind = v.w.toVar();
      const add = clamp(eY, 0, 1).toVar();
      kind.assign(mix(kind, clamp(eQ.div(max(eY, 1e-4)), 0, 1), add));
      Yf.assign(Yf.add(add.mul(float(1).sub(Yf))));
      Tm.assign(max(Tm, add.mul(0.8)));
      Tm.addAssign(min(eS.mul(1.5), 0.12).mul(float(1).sub(clamp(Tm.mul(3), 0, 1))));
      S.addAssign(eS); K.addAssign(eK);

      const thin = float(1).sub(Yf).toVar();
      const burn = min(Yf, uDt.div(uTau).mul(mix(1, 0.6, kind)).mul(thin.mul(thin).mul(2.6).add(0.5))).toVar();
      Yf.subAssign(burn);
      Tm.assign(min(Tm.add(burn.mul(2.1)), 1.25));
      const cool = Tm.mul(Tm).mul(2.4).add(0.45).mul(float(1).sub(Yf.mul(0.85)));
      Tm.mulAssign(exp(cool.mul(uDt).negate()));
      const soot = burn.mul(mix(0.035, 0.5, kind)).mul(thin.add(0.15));
      S.addAssign(soot); K.addAssign(soot.mul(mix(0.2, 1, kind)));
      const fade = exp(uDt.mul(-0.16));
      S.mulAssign(fade); K.mulAssign(fade);

      // forces
      const wp = p.mul(uH).add(uOrigin).toVar();
      const n1 = texture3D(noise, wp.mul(0.42).add(vec3(uTime.mul(0.031), uTime.mul(-0.17), uTime.mul(0.023))), 0).xyz.sub(0.5);
      const n2 = texture3D(noise, wp.mul(1.27).add(vec3(uTime.mul(-0.047), uTime.mul(-0.61), uTime.mul(0.053))), 0).xyz.sub(0.5);
      const hot = clamp(Tm.mul(1.6), 0, 1);
      const vel = v.xyz.toVar();
      vel.y.addAssign(uDt.mul(this.uBuoyancy).mul(Tm));
      vel.addAssign(n1.add(n2.mul(0.9)).mul(uDt).mul(this.uTurb).mul(hot.add(clamp(S, 0, 1).mul(0.12))));
      const hgt = clamp(wp.y.div(3), 0.02, 2), wind = uWind.mul(pow(hgt, 0.22));
      const e = min(min(p.x, dims.x.sub(p.x)), min(p.z, dims.z.sub(p.z)));
      vel.assign(mix(vel, wind, uDt.mul(mix(9, 0.25, smoothstep(0, 5, e)))));
      const isSolid = solid.element(ii).greaterThan(0.5);
      vel.assign(select(isSolid, vec3(0), clamp(vel, vec3(-14), vec3(14))));
      // scalars survive one cell inside the surface so flames touch what they burn
      const keep = select(isSolid, clamp(add.mul(4).add(eS.mul(4)), 0, 0.96), 1);
      textureStore(velA, c, vec4(vel, kind.mul(0.9995))).toWriteOnly();
      textureStore(scB, c, vec4(Tm, Yf, S, K).mul(keep)).toWriteOnly();
    })().compute(this.count);

    // --- vorticity -------------------------------------------------------------
    this.passes.curl = Fn(() => {
      const c = coordOf(int(instanceIndex)).toVar();
      const r = load(velA, c.add(X)).xyz.toVar(), l = load(velA, c.sub(X)).xyz.toVar();
      const u = load(velA, c.add(Y)).xyz.toVar(), d = load(velA, c.sub(Y)).xyz.toVar();
      const f = load(velA, c.add(Z)).xyz.toVar(), b = load(velA, c.sub(Z)).xyz.toVar();
      const w = vec3(u.z.sub(d.z).sub(f.y.sub(b.y)), f.x.sub(b.x).sub(r.z.sub(l.z)), r.y.sub(l.y).sub(u.x.sub(d.x))).mul(0.5).div(uH).toVar();
      textureStore(curlT, c, vec4(w, length(w))).toWriteOnly();
    })().compute(this.count);

    this.passes.confine = Fn(() => {
      const c = coordOf(int(instanceIndex)).toVar();
      const g = vec3(
        load(curlT, c.add(X)).w.sub(load(curlT, c.sub(X)).w),
        load(curlT, c.add(Y)).w.sub(load(curlT, c.sub(Y)).w),
        load(curlT, c.add(Z)).w.sub(load(curlT, c.sub(Z)).w)).toVar();
      const w = load(curlT, c).xyz, v = load(velA, c).toVar();
      const n = g.div(length(g).add(1e-3));
      const s = load(scB, c).toVar();
      const act = clamp(s.x.mul(2).add(s.z.mul(0.25)), 0, 1);
      const f = cross(n, w).mul(uH).mul(this.uConfine).mul(act);
      v.xyz.addAssign(clamp(f, vec3(-40), vec3(40)).mul(uDt));
      // undo some of the blur that advection adds, without creating new extremes
      const nb = [X, Y, Z].flatMap((a) => [load(scB, c.add(a)).toVar(), load(scB, c.sub(a)).toVar()]);
      const avg = nb.reduce((a, b) => a.add(b)).div(6);
      const lo = nb.reduce((a, b) => min(a, b)), hi = nb.reduce((a, b) => max(a, b));
      const sh = clamp(s.add(s.sub(avg).mul(vec4(0.05, 0.16, 0.08, 0.08))), min(lo, s), max(hi, s));
      textureStore(velB, c, v).toWriteOnly();
      textureStore(scA, c, max(sh, vec4(0))).toWriteOnly();
    })().compute(this.count);

    // --- pressure --------------------------------------------------------------
    const sol = (c: N) => {
      const inb = c.x.greaterThanEqual(0).and(c.x.lessThan(nx)).and(c.y.lessThan(ny)).and(c.z.greaterThanEqual(0)).and(c.z.lessThan(nz));
      const q = clamp(c, ivec3(0), ivec3(nx - 1, ny - 1, nz - 1));
      return select(c.y.lessThan(0), 1, select(inb, solid.element(idx(q.x, q.y, q.z)), 0));
    };
    const prs = (c: N) => {
      const inb = c.x.greaterThanEqual(0).and(c.x.lessThan(nx)).and(c.y.greaterThanEqual(0)).and(c.y.lessThan(ny)).and(c.z.greaterThanEqual(0)).and(c.z.lessThan(nz));
      const q = clamp(c, ivec3(0), ivec3(nx - 1, ny - 1, nz - 1));
      return select(inb, pressure.element(idx(q.x, q.y, q.z)), 0);
    };
    this.passes.divergence = Fn(() => {
      const ii = int(instanceIndex), c = coordOf(ii).toVar();
      const q = load(velB, c).xyz.toVar();
      // walls reflect: the velocity seen inside a wall cancels the flow into it
      const side = (a: N, ax: 'x' | 'y' | 'z') => select(sol(c.add(a)).greaterThan(0.5), q[ax].negate(), load(velB, c.add(a)).xyz[ax]);
      const d = side(X, 'x').sub(side(X.negate(), 'x')).add(side(Y, 'y').sub(side(Y.negate(), 'y'))).add(side(Z, 'z').sub(side(Z.negate(), 'z'))).mul(0.5).div(uH);
      const s = load(scA, c), expand = s.y.mul(float(1).sub(s.y)).mul(9);
      divergence.element(ii).assign(d.sub(expand));
      pressure.element(ii).mulAssign(0.85);
    })().compute(this.count);

    const relax = (color: number) => Fn(() => {
      const i = int(instanceIndex), hx = nx >> 1;
      const y = i.div(hx).mod(ny), z = i.div(hx * ny), x = i.mod(hx).mul(2).add(y.add(z).add(color).mod(2));
      const c = ivec3(x, y, z).toVar(), me = idx(c.x, c.y, c.z).toVar();
      const sum = float(0).toVar(), nf = float(0).toVar();
      for (const a of [X, Y, Z]) for (const o of [c.add(a), c.sub(a)]) {
        const f = float(1).sub(sol(o)).toVar(); sum.addAssign(prs(o).mul(f)); nf.addAssign(f);
      }
      const p = pressure.element(me);
      const want = sum.sub(divergence.element(me).mul(uH).mul(uH)).div(max(nf, 1));
      p.assign(mix(p, want, 1.55));
    })().compute(this.count / 2);
    this.passes.red = relax(0); this.passes.black = relax(1);

    this.passes.project = Fn(() => {
      const ii = int(instanceIndex), c = coordOf(ii).toVar();
      const pc = pressure.element(ii).toVar(), v = load(velB, c).toVar();
      const P = (a: N) => select(sol(c.add(a)).greaterThan(0.5), pc, prs(c.add(a)));
      const g = vec3(P(X).sub(P(X.negate())), P(Y).sub(P(Y.negate())), P(Z).sub(P(Z.negate()))).mul(0.5).div(uH);
      const out = v.xyz.sub(g).mul(float(1).sub(solid.element(ii)));
      textureStore(velC, c, vec4(clamp(out, vec3(-14), vec3(14)), v.w)).toWriteOnly();
    })().compute(this.count);

    // --- light inside the smoke: r = fire glow, g = sun/moon transmittance -------
    const lt = vec3(1 / lx, 1 / ly, 1 / lz);
    const lightPass = (from: THREE.Texture, to: THREE.Texture) => Fn(() => {
      const i = int(instanceIndex), c = ivec3(i.mod(lx), i.div(lx).mod(ly), i.div(lx * ly)).toVar();
      const uvw = vec3(c).add(0.5).mul(lt).toVar();
      const s = texture3D(scA, uvw, 0).toVar();
      const at = (o: N) => texture3D(from, uvw.add(vec3(o).mul(lt)), 0).x;
      const g = at(X).add(at(X.negate())).add(at(Y)).add(at(Y.negate())).add(at(Z)).add(at(Z.negate())).div(6);
      const cell = uH.mul(2), ext = s.z.mul(this.uSmokeSigma).mul(cell);
      const E = smoothstep(0.04, 0.5, s.y).mul(s.x.add(0.2));
      const glow = g.mul(0.965).mul(exp(ext.mul(-0.35))).add(E.mul(cell).mul(2.2));
      const od = float(0).toVar(), t = cell.mul(1.2).toVar(), dt = cell.mul(1.5).toVar();
      Loop(9, () => {
        const q = uvw.add(this.uSunDir.mul(t).div(this.uSize));
        const ins = q.x.greaterThan(0).and(q.x.lessThan(1)).and(q.y.lessThan(1)).and(q.z.greaterThan(0)).and(q.z.lessThan(1));
        od.addAssign(select(ins, texture3D(scA, q, 0).z, 0).mul(dt));
        dt.mulAssign(1.28); t.addAssign(dt);
      });
      textureStore(to, c, vec4(glow, exp(od.mul(this.uSmokeSigma).mul(-0.75)), 0, 1)).toWriteOnly();
    })().compute(lx * ly * lz);
    this.passes.lightA = lightPass(liA, liB); this.passes.lightB = lightPass(liB, liA);

    this.passes.clear = Fn(() => {
      const c = coordOf(int(instanceIndex));
      textureStore(velC, c, vec4(uWind.mul(0.6), 0)).toWriteOnly();
      textureStore(scA, c, vec4(0)).toWriteOnly();
      pressure.element(instanceIndex).assign(0);
    })().compute(this.count);
    for (const [k, v] of Object.entries(this.passes)) v.setName('Sim ' + k);
  }

  /** Place the box: `center` on the ground, `width` metres along x. Clears the gas. */
  place(center: THREE.Vector3, width: number, renderer: THREE.WebGPURenderer) {
    const h = width / this.grid.nx;
    this.uH.value = h;
    this.uSize.value.set(this.grid.nx * h, this.grid.ny * h, this.grid.nz * h);
    this.uOrigin.value.set(center.x - this.uSize.value.x / 2, center.y, center.z - this.uSize.value.z / 2);
    this.solidsDirty = true;
    renderer.compute(this.passes.clear);
  }

  setSolids(list: SolidPrim[]) {
    // anything thinner than a couple of cells would plug the grid instead of shaping the flow
    list = list.filter((p) => p.radius > this.uH.value * 1.6);
    const n = Math.min(list.length, MAX_SOLIDS);
    for (let i = 0; i < n; i++) {
      const p = list[i];
      this.solidA[i].set(p.center.x, p.center.y, p.center.z, p.radius);
      this.solidB[i].set(p.axis.x, p.axis.y, p.axis.z, p.half);
    }
    this.uSolids.value = n; this.solidsDirty = true;
  }

  /** a: xyz world, radius. b: flame rate, smoke rate, darkness, fuel kind. */
  setSources(a: Float32Array, b: Float32Array, n: number) {
    const A = this.sourceA.value, B = this.sourceB.value;
    A.array.set(a); B.array.set(b); A.needsUpdate = true; B.needsUpdate = true;
    this.sourceCount = n;
  }

  step(renderer: THREE.WebGPURenderer, dt: number) {
    this.uDt.value = dt; this.uTime.value += dt;
    const p = this.passes, list: any[] = [];
    if (this.solidsDirty) { list.push(p.solids); this.solidsDirty = false; }
    if (this.sourceCount > 0) list.push(p.splat);
    list.push(p.advect, p.curl, p.confine, p.divergence);
    for (let i = 0; i < this.grid.iterations; i++) list.push(p.red, p.black);
    list.push(p.project);
    renderer.compute(list);
  }

  updateLight(renderer: THREE.WebGPURenderer) { renderer.compute([this.passes.lightA, this.passes.lightB]); }

  dispose() { for (const t of this.textures) t.dispose(); for (const p of Object.values(this.passes)) p.dispose?.(); }
}
