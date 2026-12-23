import { BRAKE, MOTOR } from '../config';

/** Spring-applied, electrically released brake. `lift` is 0 clamped … 1 fully open. */
export class Brake {
  lift = 0; pads = 1; temp = MOTOR.ambient; failed = false; manualRelease = false;
  /** Returns the torque the brake can currently resist. */
  step(dt: number, release: boolean, dissipated: number): number {
    const open = release || this.manualRelease;
    this.lift = Math.max(0, Math.min(1, this.lift + (open ? dt / BRAKE.liftDelay : -dt / BRAKE.dropDelay)));
    this.temp += (dt * (dissipated - (this.temp - MOTOR.ambient) / BRAKE.coolingRes)) / BRAKE.heatCapacity;
    this.pads = Math.max(0.02, this.pads - dissipated * dt * BRAKE.wearPerJoule);
    return this.capacity();
  }
  get fade() {
    const f = (this.temp - BRAKE.fadeStart) / (BRAKE.fadeFull - BRAKE.fadeStart);
    return 1 - (1 - BRAKE.fadeMin) * Math.max(0, Math.min(1, f));
  }
  /** Worn pads lose spring travel, so clamping force falls off below 40 % thickness. */
  get health() { return this.failed ? 0 : Math.min(1, 0.12 + (this.pads / 0.4) * 0.88); }
  capacity() { return BRAKE.torque * this.health * this.fade * Math.max(0, 1 - this.lift * 1.6); }
}
