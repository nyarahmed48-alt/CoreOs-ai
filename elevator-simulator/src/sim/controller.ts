import { BUILDING, DOORS, ElevatorParams, SAFETY, SPEED_LOOP, TRAVEL } from '../config';
import { Brake } from './brake';
import { Doors } from './doors';
import { Hoist } from './motion';
import { Motor } from './motor';
import { MotionRef, stopDistance } from './profile';
import { Safety } from './safety';

const FH = BUILDING.floorHeight, NF = BUILDING.floors;
export type Mode = 'auto' | 'manual' | 'inspection';
export type RunState = 'idle' | 'lifting' | 'running' | 'stopping';

export interface CarEnv {
  drive: number; // per-unit drive supply voltage, 0 when the drive is dead
  control: boolean; // controller, door operator and car lighting circuit live
  rescue: boolean; // rescue inverter is feeding this car
  mayStart: boolean; // dispatcher permission (generator staggering)
  speedCap: number; // m/s, load management limit
}

/** One complete elevator: hoist, drive, brake, safety chain, doors and its controller. */
export class Elevator {
  hoist: Hoist; motor: Motor; brake = new Brake(); safety: Safety; doors = new Doors();
  mode: Mode = 'auto'; state: RunState = 'idle';
  ref = new MotionRef();
  carCalls = new Array<boolean>(NF).fill(false);
  hallUp = new Array<boolean>(NF).fill(false); hallDown = new Array<boolean>(NF).fill(false);
  dir: -1 | 0 | 1 = 0;
  target: number | null = null;
  homing = false; relevelling = false; rescueRun = false;
  evacuate = false; // a rescue ended here: everybody out
  lever = 0; // −1 … 1, manual or inspection command
  holdDoor = false; closeNow = false;
  mainBreaker = true; fuseOk = true; driveFault = ''; outOfService = false; levelComp = true;
  overspeedTest = false; // lab: the speed loop is told to run away
  extraLoad = 0; peopleLoad = 0; playerLoad = 0;
  loadCell = 0; doorTimer = 0;
  sensorError = new Array<number>(NF).fill(0); // m, faulty landing sensors
  posError = 0; // m, encoder drift
  est = 0; // m, position the controller believes
  lastStopError = 0; // m, true car sill error at the last stop
  pElec = 0; trips = 0; starts = 0; distance = 0; lastFloor = 0;
  private integ = 0; private timer = 0; private relevelWait = 0; private floorTime = 0;
  onEvent: (type: string, msg: string) => void = () => {};
  onArrive: (floor: number) => void = () => {};

  constructor(public p: ElevatorParams, public id: number, startFloor = 0) {
    this.hoist = new Hoist(p, startFloor * FH); this.motor = new Motor(p); this.safety = new Safety(p);
    this.est = startFloor * FH; this.ref.reset(this.est); this.lastFloor = startFloor;
  }

  get load() { return this.extraLoad + this.peopleLoad + this.playerLoad; }
  get floor() { return Math.max(0, Math.min(NF - 1, Math.round(this.hoist.x / FH))); }
  get estFloor() { return Math.max(0, Math.min(NF - 1, Math.round(this.est / FH))); }
  /** True height error of the car sill at the nearest landing, m. */
  get levelError() { return this.hoist.x - this.floor * FH; }
  get inDoorZone() { return Math.abs(this.est - this.estFloor * FH) < SPEED_LOOP.doorZone; }
  get overloaded() { return this.loadCell > this.p.ratedLoad * 1.1; }
  /** Bypass further hall calls: nobody else will fit. */
  get isFull() { return this.loadCell > this.p.ratedLoad * 0.85; }
  get ropeRatio() { return this.p.roping / this.p.sheaveRadius; }
  get readyToServe() { return this.mode === 'auto' && !this.outOfService && !this.driveFault && this.safety.chainClosed && !this.motor.tripped; }
  /** Direction the unbalanced hoist would drift with the brake open. */
  get lighterDir(): 1 | -1 { return this.p.cwtMass > this.p.carMass + this.load ? 1 : -1; }

  hasCalls() { return this.carCalls.some(Boolean) || this.hallUp.some(Boolean) || this.hallDown.some(Boolean); }

  tripDrive(reason: string) {
    if (this.driveFault) return;
    this.driveFault = reason; this.trips++; this.onEvent('drive', reason);
  }
  /** Reset a drive fault. The cause has to be gone first. */
  resetDrive(): boolean {
    if (this.motor.tripped && !this.motor.reset()) return false;
    this.driveFault = ''; return true;
  }
  /** Reset governor, gear and limit switches. The car must be at rest. */
  resetSafety(): boolean {
    if (Math.abs(this.hoist.v) > 0.05) return false;
    this.safety.reset(); this.posError = 0; this.est = this.hoist.x; this.relatch();
    if (this.hoist.x < -SAFETY.finalLimit * 0.8) this.hoist.x < -0.4 ? this.recoverFromPit() : 0;
    return true;
  }
  /** After a buffer strike the car is jacked back to the lowest landing during repair. */
  recoverFromPit() { this.hoist.teleport(0, this.load); this.est = 0; this.relatch(); }
  relatch() { this.state = 'idle'; this.target = null; this.homing = this.relevelling = this.rescueRun = this.evacuate = false; this.ref.reset(this.est); this.integ = 0; }

  setMode(m: Mode) {
    if (this.mode === m) return;
    this.mode = m; this.lever = 0;
    if (this.state !== 'idle') this.state = 'stopping';
    this.target = null; this.homing = false;
    if (m !== 'auto') { this.carCalls.fill(false); this.dir = 0; }
  }
  openDoor() { if (this.state === 'idle' && this.inDoorZone) { this.doors.cmd = 'open'; this.doors.floor = this.estFloor; this.doorTimer = DOORS.dwell * (this.park !== null ? 0.6 : 1); } }
  closeDoor() { this.doorTimer = 0; this.closeNow = true; this.doors.cmd = 'close'; }

  step(dt: number, env: CarEnv) {
    if (this.safety.governorTripped) this.overspeedTest = false; // the test has done its job
    const { hoist, doors, safety } = this;
    this.loadCell += ((this.load - this.loadCell) * dt) / 0.12;
    this.locate(dt);
    const supplied = env.drive > 0.7 || env.rescue;
    const fit = env.control && supplied && this.mainBreaker && !this.driveFault && !this.motor.tripped && safety.chainClosed;
    if (this.motor.tripped && !this.driveFault) this.tripDrive('Motor over-temperature');

    if (!fit) {
      if (this.state !== 'idle') {
        if (Math.abs(hoist.v) > 0.3) this.onEvent('estop', 'Drive removed while moving, brake applied');
        this.relatch();
      }
    } else this.decide(dt, env);
    this.runDoors(dt, env);
    this.drive(dt, env, fit);

    const release = fit && (this.state === 'lifting' || this.state === 'running') || (fit && this.state === 'stopping' && this.timer > 0);
    const cap = this.brake.step(dt, release, Math.abs(hoist.brakeTorque * hoist.omega));
    hoist.step(dt, {
      load: this.load, motorTorque: this.motor.torque, brakeCap: cap,
      ropeBrake: safety.ropeBrakeOn ? SAFETY.ropeBrakeForce : 0, gear: safety.gearEngaged,
    });
    this.motor.update(dt, hoist.omega);
    this.pElec = this.state === 'idle' ? 0 : this.motor.elec;
    this.distance += Math.abs(hoist.v) * dt;
    const f = this.floor;
    if (f !== this.lastFloor && Math.abs(this.levelError) < 0.4) this.lastFloor = f;
    safety.step(dt, hoist.x, hoist.v, doors.locked, Math.abs(this.levelError), false);
  }

  /** Encoder dead reckoning on the sheave, corrected by the landing sensors near each floor. */
  private locate(dt: number) {
    const enc = this.hoist.theta * (this.p.sheaveRadius / this.p.roping);
    if (!this.encInit) { this.encOffset = this.hoist.x - enc; this.encInit = true; }
    const f = this.floor, d = this.hoist.x - f * FH;
    if (Math.abs(d) < SPEED_LOOP.sensorZone) {
      const seen = this.hoist.x + this.sensorError[f];
      this.encOffset += (seen - (enc + this.encOffset)) * Math.min(1, dt / 0.05);
    }
    this.est = enc + this.encOffset; this.posError = this.est - this.hoist.x;
  }
  private encOffset = 0; private encInit = false;
  /** Call after any bench change to sheave size or roping, which rescales the encoder. */
  rebaseEncoder() { this.encInit = false; }

  private reach() {
    const v = Math.abs(this.ref.v), a = this.ref.a * Math.sign(this.ref.v || 1);
    return stopDistance(v, a, this.p.accel, this.p.jerk) + 0.12;
  }

  /** Collective control: keep going one way, answering calls in that direction. */
  nextStop(): number | null {
    const full = this.isFull;
    const pos = this.state === 'running' ? this.ref.x : this.est;
    const scan = (d: 1 | -1): number | null => {
      const min = this.state === 'running' ? this.reach() : 0.05;
      let far: number | null = null;
      for (let i = 0; i < NF; i++) {
        const f = d > 0 ? i : NF - 1 - i;
        const gap = (f * FH - pos) * d;
        // A stop we are already braking for stays valid even though it is now inside the stopping distance.
        if (gap < min && !(this.state === 'running' && f === this.target && gap > -0.1)) continue;
        const same = d > 0 ? this.hallUp[f] : this.hallDown[f], opp = d > 0 ? this.hallDown[f] : this.hallUp[f];
        if (this.carCalls[f] || (same && !full)) return f;
        if (opp && !full) far = f;
      }
      return far;
    };
    if (this.dir !== 0) {
      const a = scan(this.dir);
      if (a !== null || this.state === 'running') return a;
      return scan(-this.dir as 1 | -1);
    }
    const u = scan(1), d = scan(-1);
    if (u === null || d === null) return u ?? d;
    return Math.abs(u * FH - pos) <= Math.abs(d * FH - pos) ? u : d;
  }

  private start(target: number | null, relevel = false) {
    this.target = target; this.relevelling = relevel; this.state = 'lifting'; this.timer = 0.2; this.integ = 0;
    this.ref.reset(this.est); this.holdTheta = this.hoist.theta;
    if (!relevel) { this.floorTime = 0; this.starts++; this.onEvent('start', ''); }
  }
  private holdTheta = 0;

  private decide(dt: number, env: CarEnv) {
    const locked = this.doors.locked, level = this.est - this.estFloor * FH;
    if (this.state === 'idle') {
      this.relevelWait -= dt; this.floorTime += dt;
      const wantLevel = Math.abs(level) > SPEED_LOOP.relevelBand && this.inDoorZone && this.mode === 'auto';
      if (env.rescue) {
        if (locked && this.doors.cmd === 'close' && Math.abs(level) > SPEED_LOOP.doorZone * 0.5) {
          const d = this.lighterDir, f = d > 0 ? Math.ceil(this.est / FH) : Math.floor(this.est / FH);
          this.rescueRun = true; this.start(Math.max(0, Math.min(NF - 1, f)));
        }
        return;
      }
      if (this.mode !== 'auto') {
        if (locked && Math.abs(this.lever) > 0.03) this.start(null);
        return;
      }
      if (wantLevel && this.relevelWait <= 0 && this.levelComp) { this.start(this.estFloor, true); return; }
      if (!locked || this.doors.cmd === 'open' || this.outOfService) return;
      if (Math.abs(level) > SPEED_LOOP.doorZone) { this.homing = true; this.start(this.estFloor); return; }
      const f = this.estFloor;
      const next = this.nextStop();
      // Late callers may reopen the doors for a while, then the people already aboard get to leave.
      const waitedEnough = next !== null && this.loadCell > 40 && (this.floorTime > 11 || this.isFull);
      if ((this.carCalls[f] || this.hallUp[f] || this.hallDown[f]) && !waitedEnough) { this.arrive(f); return; }
      if (next === null) {
        this.dir = 0;
        if (this.park !== null && this.park !== f && env.mayStart && (this.parkWait += dt) > 5) { this.parkWait = 0; this.parking = true; this.start(this.park); }
        return;
      }
      if (!env.mayStart) return;
      this.parking = false;
      this.dir = next > f ? 1 : -1; this.start(next);
      return;
    }
    if (this.state === 'lifting') {
      this.timer -= dt;
      if (this.timer <= 0) { this.state = 'running'; }
      return;
    }
    if (this.state === 'running') {
      const vcap = Math.min(this.p.speedLimit, this.p.ratedSpeed, env.speedCap);
      const { accel, jerk } = this.p;
      if (this.overspeedTest) { this.ref.toSpeed(this.dir < 0 ? -this.p.ratedSpeed * 1.4 : this.p.ratedSpeed * 1.4, accel, jerk, dt); return; }
      if (!locked && !this.relevelling) { this.safety.unintended = this.safety.unintended || Math.abs(level) > SPEED_LOOP.doorZone; this.state = 'stopping'; return; }
      if (this.target === null) { // lever driving
        const top = this.mode === 'inspection' ? SPEED_LOOP.inspectionSpeed : vcap;
        let want = Math.abs(this.lever) < 0.03 ? 0 : this.lever * top;
        const end = want > 0 || (want === 0 && this.ref.v > 0) ? TRAVEL - this.ref.x : this.ref.x;
        const s = Math.sign(this.ref.v || want || 1);
        if (stopDistance(Math.abs(this.ref.v), this.ref.a * s, accel, jerk) > end - 0.01 && s * (want || s) > 0) want = 0;
        this.ref.toSpeed(want, accel, jerk, dt);
        if (want === 0 && Math.abs(this.ref.v) < 0.002) this.stop();
        return;
      }
      if (!this.relevelling && !this.homing && !this.rescueRun) {
        const n = this.nextStop();
        if (n !== null) { this.target = n; if (this.parking) { this.parking = false; this.dir = n * FH > this.ref.x ? 1 : -1; } }
      }
      let v = vcap;
      if (this.relevelling) v = SPEED_LOOP.releveSpeed; else if (this.rescueRun) v = SPEED_LOOP.rescueSpeed; else if (this.homing) v = SPEED_LOOP.homingSpeed;
      const soft = this.rescueRun ? 0.3 : 1;
      const done = this.ref.toPosition(this.target * FH, v, accel * soft, jerk * soft, dt);
      const tol = this.hoist.slipping ? 0.05 : 0.0012;
      if (done && ((Math.abs(this.est - this.target * FH) < tol && Math.abs(this.hoist.v) < 0.006) || (this.settleT += dt) > 2.5)) this.stop();
      if (!done) this.settleT = 0;
      return;
    }
    // stopping: hold still while the brake drops, then let go of the torque
    this.timer -= dt;
    if (this.timer <= -0.12) {
      this.state = 'idle'; this.integ = 0;
      const t = this.target;
      this.target = null; this.relevelWait = 0.4;
      if (this.relevelling) { this.relevelling = false; return; }
      this.lastStopError = this.levelError;
      if (this.homing) { this.homing = false; this.onEvent('homed', ''); return; }
      if (this.rescueRun) { this.rescueRun = false; this.evacuate = true; this.onEvent('rescued', `Rescue drive brought the car to floor ${this.estFloor + 1}`); if (this.inDoorZone) this.openDoor(); return; }
      if (this.parking) { this.parking = false; return; }
      if (t !== null && this.mode === 'auto') this.arrive(t);
    }
  }
  park: number | null = null; private parking = false; private parkWait = 0; // idle parking floor, set by smart dispatch
  private settleT = 0;
  private stop() { this.state = 'stopping'; this.timer = 0.02; this.settleT = 0; }

  private arrive(f: number) {
    this.carCalls[f] = false;
    const ahead = (d: number) => [...Array(NF).keys()].some((i) => (i - f) * d > 0 && (this.carCalls[i] || this.hallUp[i] || this.hallDown[i]));
    let d = this.dir;
    if (d !== 0 && !ahead(d) && !(d > 0 ? this.hallUp[f] : this.hallDown[f])) {
      if ((d > 0 ? this.hallDown[f] : this.hallUp[f]) || ahead(-d)) d = -d as 1 | -1; else d = 0;
    } else if (d === 0) d = this.hallUp[f] ? 1 : this.hallDown[f] ? -1 : 0;
    this.dir = d;
    if (d >= 0) this.hallUp[f] = false;
    if (d <= 0) this.hallDown[f] = false;
    this.onArrive(f); this.onEvent('arrive', '');
    this.openDoor();
  }

  private runDoors(dt: number, env: CarEnv) {
    const d = this.doors;
    if (this.state === 'running' && !this.relevelling) d.cmd = 'close';
    if (this.mode === 'auto' && d.cmd === 'open' && d.pos > 0.98 && !env.rescue && !this.outOfService) {
      if (this.overloaded || this.holdDoor || d.blocked) this.doorTimer = Math.max(this.doorTimer, 1.2);
      else this.doorTimer -= dt;
      if (this.doorTimer <= 0 || (this.closeNow && !d.blocked && !this.overloaded)) { d.cmd = 'close'; this.closeNow = false; }
    }
    if (d.pos < 0.02) this.closeNow = false;
    const r = d.retries;
    d.step(dt, env.control || env.rescue);
    if (d.retries !== r) {
      this.doorTimer = 1.5; this.onEvent('door', `Doors stalled at ${Math.round(d.pos * 100)} % open`);
      if (d.retries >= 3 && !this.outOfService) { this.outOfService = true; d.cmd = 'open'; this.onEvent('oos', 'Taken out of service: doors will not close'); }
    }
  }

  /** Cascaded position and speed loops with load-cell and acceleration feed-forward. */
  private drive(dt: number, env: CarEnv, fit: boolean) {
    const { p, hoist } = this;
    if (!fit || this.state === 'idle') { this.motor.command(0, 0); this.integ = 0; return; }
    const k = this.ropeRatio, r = 1 / k;
    let vc = 0, ac = 0;
    if (this.state === 'running') {
      ac = this.ref.a;
      vc = this.ref.v;
      if (this.target !== null && !this.overspeedTest) {
        vc += Math.max(-0.12, Math.min(0.12, SPEED_LOOP.kPos * (this.ref.x - this.est)));
        if (Math.abs(this.ref.x - this.est) > 0.6) this.ref.reset(this.est, this.ref.v, this.ref.a);
      } else this.ref.x = this.est;
    }
    const err = vc * k - hoist.omega;
    this.integ = Math.max(-1500, Math.min(1500, this.integ + SPEED_LOOP.ki * err * dt));
    const ff = (p.carMass + this.loadCell - p.cwtMass) * p.g * r + ac * hoist.equivalentMass(this.loadCell) * r;
    const V = env.rescue ? 0.6 : env.drive;
    this.motor.command(ff + SPEED_LOOP.kp * err + this.integ, V);
    if (Math.abs(ff + this.integ) > this.motor.peakTorque) this.integ *= 0.9;
  }
}
