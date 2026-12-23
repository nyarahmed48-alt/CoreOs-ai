import { ElevatorParams, MOTOR } from '../config';

/** Gearless permanent-magnet motor: torque limit, current, losses and a one-body thermal model. */
export class Motor {
  torque = 0; current = 0; temp = MOTOR.ambient; tripped = false;
  mech = 0; loss = 0; elec = 0; // W, elec > 0 draws from the DC link
  coolingBlocked = false;
  constructor(public p: ElevatorParams) {}
  get ratedTorque() { return this.p.motorPower / ((this.p.ratedSpeed * this.p.roping) / this.p.sheaveRadius); }
  get peakTorque() { return this.ratedTorque * MOTOR.peakRatio; }

  command(torque: number, voltage: number) {
    const lim = this.tripped ? 0 : this.peakTorque * Math.min(1, Math.max(0, voltage / 0.88));
    this.torque = Math.max(-lim, Math.min(lim, torque));
  }
  update(dt: number, omega: number) {
    this.current = Math.abs(this.torque) / MOTOR.torquePerAmp;
    this.mech = this.torque * omega;
    const eff = this.p.driveEff;
    const copper = MOTOR.copperLossRated * (this.torque / 650) ** 2;
    const conv = this.mech >= 0 ? this.mech * (1 / eff - 1) : -this.mech * (1 - eff);
    this.loss = Math.max(copper, conv);
    this.elec = this.mech + this.loss;
    const res = MOTOR.coolingRes * (this.coolingBlocked ? 7 : 1);
    const heat = copper + conv * 0.35;
    this.temp += (dt * (heat * (this.coolingBlocked ? 6 : 1) - (this.temp - MOTOR.ambient) / res)) / MOTOR.heatCapacity;
    if (this.temp > MOTOR.tripTemp) this.tripped = true;
  }
  reset() { if (this.temp < MOTOR.resetTemp) this.tripped = false; return !this.tripped; }
}
