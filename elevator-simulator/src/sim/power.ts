import { GEN, MOTOR, POWER } from '../config';
import { Generator } from './generator';

export type GridState = 'ok' | 'dip' | 'brownout' | 'outage';
export type Source = 'grid' | 'gen' | 'off';

/** DC link of one drive. The front end can only push back what the supply will accept. */
export class DriveLink {
  v: number = POWER.dcNominal; chop = 0; ac = 0; // V, W into the resistor, W drawn from the AC bus
  step(dt: number, motor: number, busPu: number, accept: number, resistorOk: boolean): 'high' | 'low' | null {
    const live = busPu > 0.6;
    const hold = (POWER.dcNominal - this.v) * 220;
    this.ac = live ? Math.max(-accept, Math.min(90000 * busPu, motor + hold)) : 0;
    this.chop = resistorOk ? (Math.max(0, Math.min(1, (this.v - POWER.dcChopOn) / 15)) * this.v * this.v) / POWER.resistorOhm : 0;
    const e = 0.5 * POWER.dcCap * this.v * this.v + (this.ac - motor - this.chop) * dt;
    this.v = Math.sqrt(Math.max(0, (2 * e) / POWER.dcCap));
    if (!live && Math.abs(motor) < 1) this.v = Math.max(0, this.v - dt * 45);
    if (this.v > POWER.dcTripHigh) { this.v = POWER.dcTripHigh; return 'high'; }
    return this.v < POWER.dcTripLow && Math.abs(motor) > 1 ? 'low' : null;
  }
}

/** Grid → main breaker → transfer switch ← generator; transfer switch → main bus → loads. */
export class PowerSystem {
  gen = new Generator();
  grid: GridState = 'ok'; gridTimer = 0; gridV = 1; // per unit
  gridBreaker = true; genBreaker = false;
  ats: Source = 'grid'; atsAuto = true; atsTarget: Source = 'grid'; private atsMove = 0;
  links = [new DriveLink(), new DriveLink()];
  shed = { lights: false, fans: false, pumps: false };
  resistorOn = true; resistorFailed = false; resistorTemp: number = MOTOR.ambient; resistorHot = false; resistorW = 0;
  busV = 1; busHz: number = POWER.freq; // per unit, Hz
  loads = { drives: 0, lights: 0, fans: 0, pumps: 0, doors: 0, controls: 0 };
  total = 0; imported = 0; exported = 0; // W, J, J
  emergencyJ: number = POWER.emergencyCapacity; rescueJ: number = POWER.rescueCapacity;
  rescueFaulty = false; lightsScale = 1;
  private gridLost = 0; private gridBack = 0;
  onEvent: (type: string, msg: string, bad: boolean) => void = () => {};

  constructor() {
    this.gen.onEvent = (m, bad) => { if (bad && this.gen.state === 'tripped') this.genBreaker = false; this.onEvent('generator', m, bad); };
  }

  get source(): Source { return this.ats === 'grid' && this.gridBreaker && this.gridV > 0.4 ? 'grid' : this.ats === 'gen' && this.genBreaker && this.gen.volts > 200 ? 'gen' : 'off'; }
  get live() { return this.source !== 'off' && this.busV > 0.6; }
  get resistorOk() { return this.resistorOn && !this.resistorFailed && !this.resistorHot; }
  /** 0 … 1 brightness of normal lighting. */
  get lightLevel() { return this.live && !this.shed.lights ? Math.min(1, Math.max(0, (this.busV - 0.4) / 0.55)) : 0; }
  get emergencyLight() { return !this.live && this.emergencyJ > 0; }

  setGrid(state: GridState, seconds = 0) {
    if (state !== this.grid) this.onEvent('grid', { ok: 'Grid supply restored', dip: 'Voltage dip on the grid', brownout: 'Brownout: grid voltage low', outage: 'Grid supply lost' }[state], state !== 'ok');
    this.grid = state; this.gridTimer = seconds;
  }
  closeGenBreaker(): string | null {
    if (this.genBreaker) return null;
    if (!this.gen.ready) return 'Generator breaker blocked: needs 1500 rpm, 50 Hz and 400 V';
    this.genBreaker = true; return null;
  }
  transfer(to: Source) { if (this.ats === to && this.atsMove <= 0) return; this.atsTarget = to; this.ats = 'off'; this.atsMove = to === 'off' ? 0 : POWER.transferTime; this.onEvent('ats', `Transfer switch to ${{ grid: 'grid', gen: 'generator', off: 'off' }[to]}`, false); }

  step(dt: number, motorW: [number, number], doorsMoving: number): ('high' | 'low' | null)[] {
    if (this.gridTimer > 0 && (this.gridTimer -= dt) <= 0) this.setGrid('ok');
    const open = { ok: 1, dip: 0.72, brownout: 0.82, outage: 0 }[this.grid];
    const zdrop = this.ats === 'grid' ? this.total * POWER.gridImpedance : 0;
    this.gridV += ((open - zdrop) - this.gridV) * Math.min(1, dt / 0.03);

    if (this.atsMove > 0 && (this.atsMove -= dt) <= 0) this.ats = this.atsTarget;
    if (this.atsAuto) this.automatic(dt);

    const src = this.source;
    const pu = src === 'grid' ? this.gridV : src === 'gen' ? this.gen.volts / POWER.vLine : 0;
    this.busV += (pu - this.busV) * Math.min(1, dt / 0.02);
    this.busHz = src === 'gen' ? this.gen.freq : src === 'grid' ? POWER.freq : 0;

    const v2 = this.live ? this.busV ** 2 : 0, L = this.loads;
    L.lights = this.shed.lights ? 0 : POWER.lights * this.lightsScale * v2;
    L.fans = this.shed.fans ? 0 : POWER.fans * v2; L.pumps = this.shed.pumps ? 0 : POWER.pumps * v2;
    L.controls = this.live ? POWER.controls : 0; L.doors = this.live ? doorsMoving * 400 : 0;
    const house = L.lights + L.fans + L.pumps + L.controls + L.doors;

    // How much regeneration the supply can take: anything on grid, only a little on the engine.
    const accept = src === 'grid' ? 1e6 : src === 'gen' ? house + POWER.genAbsorb : 0;
    let room = accept; this.resistorW = 0; L.drives = 0;
    const trips = this.links.map((k, i) => {
      const other = Math.max(0, this.links[1 - i].ac);
      const t = k.step(dt, motorW[i], this.live ? this.busV : 0, Math.max(0, room + other), this.resistorOk);
      if (k.ac < 0) room += k.ac;
      this.resistorW += k.chop; L.drives += k.ac;
      return t;
    });
    this.total = house + L.drives;
    if (src === 'grid') { if (this.total > 0) this.imported += this.total * dt; else this.exported -= this.total * dt; }
    if (this.gen.omega > 0 || this.gen.state !== 'stopped') this.gen.step(dt, src === 'gen' ? this.total : 0, src === 'gen');
    if (this.genBreaker && (this.gen.state === 'stopped' || this.gen.state === 'tripped')) this.genBreaker = false;

    this.resistorTemp += (dt * (this.resistorW - (this.resistorTemp - MOTOR.ambient) * POWER.resistorCooling)) / POWER.resistorHeat;
    if (!this.resistorHot && this.resistorTemp > POWER.resistorTrip) { this.resistorHot = true; this.onEvent('resistor', 'Braking resistor overheated and disconnected', true); }
    if (this.resistorHot && this.resistorTemp < 220) this.resistorHot = false;

    if (this.live) {
      this.emergencyJ = Math.min(POWER.emergencyCapacity, this.emergencyJ + 900 * dt);
      if (!this.rescueFaulty) this.rescueJ = Math.min(POWER.rescueCapacity, this.rescueJ + 1500 * dt);
    } else this.emergencyJ = Math.max(0, this.emergencyJ - POWER.emergencyLoad * dt);
    return trips;
  }

  /** Automatic transfer: start on grid loss, change over when ready, return when the grid is steady. */
  private automatic(dt: number) {
    const healthy = this.gridV > 0.85 && this.gridBreaker && this.gridV < 1.12;
    if (healthy) { this.gridBack += dt; this.gridLost = 0; } else { this.gridLost += dt; this.gridBack = 0; }
    if (this.atsMove > 0) return;
    if (this.ats !== 'gen' && this.gridLost > POWER.gridLossDelay) {
      if (this.gen.state === 'stopped' && !this.gen.wantRun && !this.autoFailed) { this.gen.choke = this.gen.coolant < 40; if (this.gen.start()) this.autoFailed = true; }
      if (this.gen.state === 'cranking' && this.gen.coolant < 40) this.gen.choke = true;
      if (this.gen.state === 'running') this.gen.choke = false;
      if (this.gen.ready) { this.closeGenBreaker(); this.transfer('gen'); }
    } else if (this.ats === 'gen' && this.gridBack > POWER.gridReturnDelay) { this.transfer('grid'); }
    else if (this.ats === 'off' && healthy && this.gridBack > 1) this.transfer('grid');
    if (healthy) { this.autoFailed = false; if (this.ats === 'grid' && this.gridBack > POWER.gridReturnDelay + 2 && this.gen.state === 'running' && this.genBreaker) { this.genBreaker = false; this.gen.stop(); } }
  }
  private autoFailed = false;
  get genLoadFraction() { return this.source === 'gen' ? this.total / GEN.ratedW : 0; }
}
