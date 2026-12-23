import { GEN } from '../config';

export type GenState = 'stopped' | 'cranking' | 'warming' | 'running' | 'cooldown' | 'tripped';
const W0 = (GEN.rpm * 2 * Math.PI) / 60;

/** Diesel generator set: starter, engine with governor, alternator with AVR, and its protections. */
export class Generator {
  state: GenState = 'stopped';
  omega = 0; angle = 0; rack = 0; rackCmd = 0; volts = 0; load = 0; // rad/s, rad, 0…1, V, W
  fuel = 82; battery = 1; coolant = 22; oil = 0; // L, 0…1, °C, bar
  choke = false; throttleTrim = 0; voltTrim = 0; // cold-start aid, rpm, V
  filterClog = 0; batteryDead = false; tripReason = '';
  smoke = 0; engineTorque = 0; overload = 0; hours = 0; fuelUsed = 0;
  wantRun = false;
  private integ = 0; private t = 0; private fires = 0; private under = 0; private over = 0; private rev = 0; private lowOil = 0;
  onEvent: (msg: string, bad: boolean) => void = () => {};

  get rpm() { return (this.omega * 60) / (2 * Math.PI); }
  /** f = poles × rpm / 120 */
  get freq() { return (GEN.poles * this.rpm) / 120; }
  get ready() { return this.state === 'running' && Math.abs(this.volts - 400) < 28 && Math.abs(this.freq - 50) < 2; }
  get batteryVolts() { return this.batteryDead ? 7.4 : 22.8 + 3 * this.battery - (this.state === 'cranking' ? 3.6 : 0) + (this.omega > 80 ? 1.6 : 0); }

  start(): string | null {
    if (this.state === 'tripped') return 'Generator is locked out. Reset the trip first.';
    if (this.state !== 'stopped' && this.state !== 'cooldown') return null;
    this.wantRun = true;
    if (this.state === 'cooldown') { this.state = 'running'; return null; }
    if (this.batteryDead || this.battery < 0.06) { this.wantRun = false; this.onEvent('Starter clicks but will not crank: battery flat', true); return 'Battery flat'; }
    this.state = 'cranking'; this.t = 0; this.fires = 0; this.onEvent('Cranking', false); return null;
  }
  stop() { this.wantRun = false; if (this.state === 'running') { this.state = 'cooldown'; this.t = 0; } else if (this.state !== 'tripped') this.state = 'stopped'; }
  emergencyStop() { this.wantRun = false; this.trip('Emergency stop'); }
  reset() { if (this.state === 'tripped') { this.state = 'stopped'; this.tripReason = ''; } this.overload = this.under = this.over = this.rev = this.lowOil = 0; }
  trip(reason: string) {
    if (this.state === 'tripped') return;
    this.state = 'tripped'; this.tripReason = reason; this.wantRun = false; this.onEvent(`Generator tripped: ${reason}`, true);
  }

  /** `load` is the electrical power taken from the terminals, W (negative pushes power back). */
  step(dt: number, load: number, connected: boolean) {
    this.load = connected ? load : 0;
    const w = this.omega, burning = (this.state === 'cranking' && this.fires > 1) || this.state === 'warming' || this.state === 'running' || this.state === 'cooldown';
    let crank = 0;
    if (this.state === 'cranking') {
      this.t += dt;
      this.battery = Math.max(0, this.battery - (GEN.crankPower * dt) / GEN.batteryJ);
      crank = GEN.crankTorque * Math.max(0, 1 - w / 32) * (0.5 + 0.5 * this.battery);
      const cold = this.coolant < 40;
      // Enough cranking speed, fuel and heat: a cold engine wants the start aid.
      if (w > 14 && this.fuel > 0) this.fires += dt * (cold ? (this.choke ? 1.1 : 0.42) : 1.4) * (1 - 0.6 * this.filterClog);
      if (this.fires > 1 && w > 40) { this.state = 'warming'; this.t = 0; this.onEvent('Engine firing, warming up', false); }
      if (this.t > GEN.crankLimit || this.battery < 0.03) { this.state = 'stopped'; this.wantRun = false; this.onEvent('Failed to start: crank limit reached', true); }
    } else if (this.state === 'warming') {
      this.t += dt;
      if (this.t > GEN.warmTime) { this.state = 'running'; this.onEvent('Governor to 1500 rpm', false); }
    } else if (this.state === 'cooldown') {
      this.t += dt; if (this.t > GEN.cooldown) this.state = 'stopped';
    }
    if (burning && this.fuel <= 0) this.trip('Out of fuel');

    // Governor: PI on speed, acting through a lagging fuel rack.
    const target = this.state === 'warming' ? (GEN.idleRpm * 2 * Math.PI) / 60 : W0 * (1 + this.throttleTrim / GEN.rpm);
    const err = target - w;
    if (burning) {
      const cmd = GEN.govKp * err + this.integ;
      if ((cmd < 1 || err < 0) && (cmd > 0 || err > 0)) this.integ = Math.max(0, Math.min(1, this.integ + GEN.govKi * err * dt * 4));
      this.rackCmd = Math.max(0, Math.min(1, cmd));
    } else { this.rackCmd = 0; this.integ = 0; }
    this.rack += ((this.rackCmd - this.rack) * dt) / GEN.rackLag;
    const breathing = 1 - 0.35 * ((w - 150) / 150) ** 2;
    const warmChoke = this.choke && this.coolant > 45 ? 0.72 : 1;
    this.engineTorque = burning ? this.rack * GEN.maxTorque * Math.max(0.2, breathing) * (1 - 0.68 * this.filterClog) * warmChoke : 0;
    const drag = w > 0.01 ? GEN.friction + GEN.frictionViscous * w : 0;
    const eff = this.load >= 0 ? 1 / GEN.altEff : GEN.altEff;
    const electric = w > 20 ? (this.load * eff) / w : 0;
    this.omega = Math.max(0, w + (dt * (this.engineTorque + crank - drag - electric)) / GEN.inertia);
    this.angle += this.omega * dt;

    // Alternator excitation with volts-per-hertz roll-off.
    const field = this.state === 'running' || this.state === 'cooldown' ? Math.min(1, Math.max(0, (this.rpm - 1000) / 400)) : 0;
    const vt = (400 + this.voltTrim) * field * Math.min(1, this.freq / 47) - (this.load / GEN.ratedW) * 6;
    this.volts += ((Math.max(0, vt) - this.volts) * dt) / GEN.avrTau;

    // Fluids
    const pe = Math.max(0, this.load);
    if (burning) { const f = (GEN.fuelIdle + pe * GEN.fuelPerJ) * dt; this.fuel = Math.max(0, this.fuel - f); this.fuelUsed += f; this.hours += dt / 3600; }
    if (this.rpm > 1200 && !this.batteryDead) this.battery = Math.min(1, this.battery + dt / 400);
    const heat = burning ? 2.2 + (pe / GEN.ratedW) * 5.5 : 0;
    const fan = Math.max(0, this.coolant - 82) * 0.36 * (this.rpm / 1500) + (this.coolant - 22) * 0.012;
    this.coolant += dt * (heat - fan) * 0.8;
    const oilT = this.rpm > 50 ? Math.min(4.6, this.rpm / 330) : 0;
    this.oil += ((oilT - this.oil) * dt) / 0.5;
    this.smoke += ((burning ? 0.12 + Math.max(0, this.rack - 0.55) * 1.6 + (warmChoke < 1 ? 0.6 : 0) + (this.state === 'warming' ? 0.5 : 0) : 0) - this.smoke) * dt * 2;

    if (this.state === 'running') {
      this.overload = Math.max(0, this.overload + (pe / GEN.ratedW - 1) * dt * (pe > GEN.ratedW ? 1 : 0.3));
      if (this.overload > GEN.overloadTrip) return this.trip(`Overload ${(pe / 1000).toFixed(0)} kW on a ${GEN.ratedW / 1000} kW set`);
      const f = this.freq;
      this.under = connected && f < GEN.underHz ? this.under + dt : 0; this.over = f > GEN.overHz ? this.over + dt : 0;
      this.rev = this.load < GEN.reverseW ? this.rev + dt : 0; this.lowOil = this.oil < GEN.oilTrip ? this.lowOil + dt : 0;
      if (this.under > 0.8) return this.trip('Under-frequency');
      if (this.over > 0.5) return this.trip('Over-frequency');
      if (this.rev > 0.6) return this.trip('Reverse power');
      if (this.lowOil > 5) return this.trip('Low oil pressure');
      if (this.coolant > GEN.coolantTrip) return this.trip('Engine overheated');
    }
  }
}
