import { BUILDING, ElevatorParams, LOSSES, ROPE, SAFETY, TRAVEL } from '../config';
import { ropeDamping, ropeStiffness } from './ropes';
import { solveTraction, tractionLimit } from './traction';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export interface HoistInputs {
  load: number; // kg in the car
  motorTorque: number; // N·m at the sheave
  brakeCap: number; // N·m the machine brake can resist
  ropeBrake: number; // N the rope brake can resist
  gear: boolean; // safety gear wedges on the rails
}

/** Where every joule went. Used by the energy balance test and the engineering view. */
export interface EnergyLedger {
  motor: number; brake: number; friction: number; rope: number; slip: number; gear: number; buffer: number; hangingGravity: number;
}

/**
 * The hoist: car, counterweight and sheave are separate bodies joined by elastic ropes.
 * x is the car floor height above the lowest landing, y the counterweight height, s the rope travel
 * over the sheave (positive raises the car). Semi-implicit Euler at the fixed step.
 */
export class Hoist {
  x = 0; v = 0; a = 0; // car
  y = TRAVEL; w = 0; aw = 0; // counterweight
  s = 0; sv = 0; // rope over the sheave
  theta = 0; omega = 0; // sheave
  t1 = 0; t2 = 0; // N at the sheave: car side, counterweight side
  ratio = 1; limit = 1.87; slipping = false; slipSpeed = 0; slipHeat = 0; wear = 0;
  ropesIntact = 6; strandFactor = 1; // broken strands reduce stiffness
  muScale = 1; // oil on the ropes
  gearForce = 0; bufferCar = 0; bufferCwt = 0; bufferForce = 0; peakBufferSpeed = 0;
  forces = { rope: 0, weight: 0, friction: 0, other: 0 }; // N on the car, up positive
  brakeTorque = 0;
  energy: EnergyLedger = { motor: 0, brake: 0, friction: 0, rope: 0, slip: 0, gear: 0, buffer: 0, hangingGravity: 0 };
  private o1 = 0; private o2 = 0;

  constructor(public p: ElevatorParams, floorHeight = 0) {
    this.ropesIntact = p.ropeCount;
    this.x = floorHeight; this.y = TRAVEL - floorHeight;
    this.settle(0);
  }

  private h1() { return Math.max(0.6, TRAVEL + BUILDING.overhead - this.x); }
  private h2() { return Math.max(0.6, TRAVEL + BUILDING.overhead - this.y); }
  private n() { return this.ropesIntact * this.strandFactor; }
  private lin() { return this.p.ropeMass ? this.ropesIntact * ROPE.linear : 0; }
  /** Chain chosen so that it exactly offsets the rope weight for the current roping. */
  private chain() { return this.p.compChain && this.p.ropeMass ? this.p.ropeCount * ROPE.linear * this.p.roping : 0; }
  private hangCar() { return (this.chain() + (this.p.ropeMass ? ROPE.cableLinear * 0.5 : 0)) * Math.max(0, this.x + 1); }
  private hangCwt() { return this.chain() * Math.max(0, this.y + 1); }

  /** Put the ropes in static equilibrium at the present position (start-up and bench changes). */
  settle(load: number) {
    const { p } = this, R = p.roping;
    this.ropesIntact = Math.min(this.ropesIntact, p.ropeCount);
    const n = this.n(); if (n <= 0) return;
    const T1 = ((p.carMass + load + this.hangCar()) * p.g) / R, T2 = ((p.cwtMass + this.hangCwt()) * p.g) / R;
    this.o1 = T1 / ropeStiffness(n, R * this.h1()) - this.s + R * this.x;
    this.o2 = T2 / ropeStiffness(n, R * this.h2()) + this.s + R * this.y;
    this.t1 = T1 + this.lin() * p.g * this.h1(); this.t2 = T2 + this.lin() * p.g * this.h2();
  }

  teleport(x: number, load: number) {
    this.x = x; this.y = TRAVEL - x; this.v = this.w = this.sv = this.omega = 0;
    this.gearForce = this.bufferForce = this.bufferCar = this.bufferCwt = 0; this.settle(load);
  }

  /** Mass that the motor has to accelerate, referred to the car, including rotating inertia. */
  equivalentMass(load: number) {
    const { p } = this;
    return p.carMass + load + p.cwtMass + p.inertia / (p.sheaveRadius / p.roping) ** 2;
  }
  mechanicalEnergy(load: number) {
    const { p } = this, R = p.roping, n = this.n();
    let e = 0.5 * (p.carMass + load) * this.v ** 2 + 0.5 * p.cwtMass * this.w ** 2 + 0.5 * p.inertia * this.omega ** 2
      + (p.carMass + load) * p.g * this.x + p.cwtMass * p.g * this.y;
    if (n > 0) {
      const e1 = Math.max(0, this.s - R * this.x + this.o1), e2 = Math.max(0, -this.s - R * this.y + this.o2);
      e += 0.5 * ropeStiffness(n, R * this.h1()) * e1 * e1 + 0.5 * ropeStiffness(n, R * this.h2()) * e2 * e2;
    }
    return e;
  }

  step(dt: number, u: HoistInputs) {
    const { p, energy: E } = this, R = p.roping, r = p.sheaveRadius, g = p.g, n = this.n();
    const h1 = this.h1(), h2 = this.h2(), lin = this.lin();
    const hang1 = lin * g * h1, hang2 = lin * g * h2;
    const surface = this.omega * r;

    // --- Ropes and traction ---
    this.limit = tractionLimit(p.mu * this.muScale * (1 - 0.35 * this.wear), p.wrapDeg);
    let T1 = 0, T2 = 0;
    if (n > 0) {
      const k1 = ropeStiffness(n, R * h1), k2 = ropeStiffness(n, R * h2);
      const c1 = ropeDamping(k1), c2 = ropeDamping(k2);
      const e1 = this.s - R * this.x + this.o1, e2 = -this.s - R * this.y + this.o2;
      const lim = this.slipping ? Math.pow(this.limit, ROPE.kineticRatio) : this.limit;
      // First ask whether the ropes grip at sheave speed, using the plain spring-damper.
      let res = solveTraction(k1 * e1 - c1 * R * this.v + hang1, c1, k2 * e2 - c2 * R * this.w + hang2, c2, surface, lim, u.ropeBrake);
      if (res.slipping) {
        // Implicit in rope travel, because the massless rope's own time constant is shorter than a step.
        const d1 = c1 + k1 * dt, d2 = c2 + k2 * dt, lk = Math.pow(this.limit, ROPE.kineticRatio);
        res = solveTraction(k1 * e1 - d1 * R * this.v + hang1, d1, k2 * e2 - d2 * R * this.w + hang2, d2, surface, lk, u.ropeBrake);
      }
      this.slipping = res.slipping; this.sv = res.ropeSpeed; this.t1 = res.s1; this.t2 = res.s2;
      T1 = Math.max(0, res.s1 - hang1); T2 = Math.max(0, res.s2 - hang2);
      const d1 = e1 > 0 ? T1 - k1 * e1 : 0, d2 = e2 > 0 ? T2 - k2 * e2 : 0;
      E.rope += (Math.abs(d1 * (this.sv - R * this.v)) + Math.abs(d2 * (-this.sv - R * this.w))) * dt;
    } else { this.slipping = false; this.sv = surface; this.t1 = this.t2 = 0; }
    this.ratio = this.t1 >= this.t2 ? this.t1 / Math.max(1, this.t2) : this.t2 / Math.max(1, this.t1);
    this.slipSpeed = this.sv - surface;
    const pull = this.t1 - this.t2;
    this.slipHeat = Math.abs(pull * this.slipSpeed);
    E.slip += this.slipHeat * dt;
    this.wear = Math.min(1, this.wear + this.slipHeat * dt * ROPE.wearPerJoule);

    // --- Sheave ---
    const I = p.inertia + lin * (h1 + h2) * r * r;
    const bearing = p.guideFriction ? LOSSES.bearing : 0;
    const free = this.omega + (dt * (u.motorTorque - pull * r)) / I;
    const cap = u.brakeCap + bearing + (this.slipping ? 0 : u.ropeBrake * r);
    const stop = clamp(-free * I / dt, -cap, cap);
    this.brakeTorque = stop;
    const om = free + (stop * dt) / I, mean = (om + this.omega) / 2;
    E.motor += u.motorTorque * mean * dt;
    E.brake += Math.abs(stop * mean) * dt;
    this.omega = om; this.theta += om * dt;
    this.s += (this.slipping || n <= 0 ? this.sv : om * r) * dt;

    // --- Car ---
    const mc = p.carMass + u.load, hc = this.hangCar();
    const fr = (v: number, drag: number) => {
      const f = (p.guideFriction ? LOSSES.guideCoulomb * Math.tanh(v / 0.012) + LOSSES.guideViscous * v : 0) + (p.airDrag ? drag * v * Math.abs(v) : 0);
      return -f;
    };
    const f1 = fr(this.v, LOSSES.drag);
    const buf1 = this.buffer(this.x, this.v, mc, dt);
    this.bufferCar = clamp(-(this.x + SAFETY.bufferGap), 0, SAFETY.bufferStroke + 0.05);
    let other = buf1;
    if (this.x > TRAVEL + 1.0) other -= SAFETY.bufferStop * (this.x - TRAVEL - 1.0) + 4e4 * Math.max(0, this.v); // overhead structure
    const F = R * T1 - (mc + hc) * g + f1 + other;
    let v1 = this.v + (dt * F) / (mc + hc);
    this.gearForce = 0;
    if (u.gear && v1 < 0) {
      const capG = (1 + SAFETY.gearDecel) * mc * g;
      this.gearForce = Math.min(capG, (-v1 * (mc + hc)) / dt);
      v1 += (this.gearForce * dt) / (mc + hc);
      E.gear += this.gearForce * Math.abs((v1 + this.v) / 2) * dt;
    }
    const vm = (v1 + this.v) / 2;
    E.friction += Math.abs(f1 * vm) * dt; E.buffer += Math.abs(other * vm) * dt;
    E.hangingGravity += (hc * g * vm - (hang1 - hang2) * this.sv * 0) * dt;
    this.a = (v1 - this.v) / dt; this.v = v1; this.x += v1 * dt;
    this.forces.rope = R * T1; this.forces.weight = -(mc + hc) * g; this.forces.friction = f1; this.forces.other = other + this.gearForce;

    // --- Counterweight ---
    const mw = p.cwtMass, hw = this.hangCwt(), f2 = fr(this.w, LOSSES.drag * 0.3);
    const buf2 = this.buffer(this.y, this.w, mw, dt);
    this.bufferCwt = clamp(-(this.y + SAFETY.bufferGap), 0, SAFETY.bufferStroke + 0.05);
    this.bufferForce = buf1 + buf2;
    const w1 = this.w + (dt * (R * T2 - (mw + hw) * g + f2 + buf2)) / (mw + hw);
    const wm = (w1 + this.w) / 2;
    E.friction += Math.abs(f2 * wm) * dt; E.buffer += Math.abs(buf2 * wm) * dt; E.hangingGravity += hw * g * wm * dt;
    this.aw = (w1 - this.w) / dt; this.w = w1; this.y += w1 * dt;
  }

  /** Oil buffer: force rises with speed squared and as the orifices close along the stroke. */
  private buffer(pos: number, vel: number, m: number, dt: number) {
    const c = -(pos + SAFETY.bufferGap);
    if (c <= 0) return 0;
    if (vel < 0 && c < 0.03) this.peakBufferSpeed = Math.max(this.peakBufferSpeed, -vel);
    const S = SAFETY.bufferStroke;
    let f = SAFETY.bufferSpring * Math.min(c, S);
    if (vel < 0) f += Math.min((SAFETY.bufferC * vel * vel) / Math.max(0.08, 1 - c / S), (-vel * m) / dt * 0.5);
    if (c > S) f += SAFETY.bufferStop * (c - S) + (vel < 0 ? -vel * 6e4 : 0);
    return f;
  }
}
