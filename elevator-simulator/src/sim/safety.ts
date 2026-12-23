import { ElevatorParams, SAFETY, TRAVEL } from '../config';

/** Overspeed governor, safety gear, rope brake, limit switches and the electrical safety chain. */
export class Safety {
  governorTripped = false; governorEnabled = true; tripSpeed = 0; tripTravel = 0;
  peak = 0; // highest speed since the governor tripped
  gearEngaged = false; gearEnabled = true; gearTimer = 0;
  ropeBrakeOn = false; ropeBrakeEnabled = true; private rbTimer = 0; private prevV = 0; private prevX = 0;
  finalLimit = false; eStop = false; pitStop = false; unintended = false;
  flyweight = 0; // 0 … 1 swing of the governor weights
  onTrip: (what: 'governor-down' | 'governor-up' | 'gear' | 'rope-brake' | 'final-limit' | 'unintended') => void = () => {};
  constructor(public p: ElevatorParams) {}
  get tripPoint() { return this.p.ratedSpeed * SAFETY.overspeedRatio; }

  step(dt: number, x: number, v: number, doorsLocked: boolean, distFromFloor: number, relevelling: boolean) {
    this.flyweight = Math.min(1, (v / this.tripPoint) ** 2);
    if (this.governorEnabled && !this.governorTripped && Math.abs(v) >= this.tripPoint) {
      // Interpolate inside the step so the recorded trip point does not depend on where the step fell.
      const k = Math.min(1, Math.max(0, (this.tripPoint - Math.abs(this.prevV)) / Math.max(1e-9, Math.abs(v) - Math.abs(this.prevV))));
      this.governorTripped = true; this.tripSpeed = Math.abs(this.prevV + (v - this.prevV) * k); this.tripTravel = this.prevX + (x - this.prevX) * k;
      this.onTrip(v < 0 ? 'governor-down' : 'governor-up');
      this.gearTimer = v < 0 ? SAFETY.gearDelay : 0;
      this.rbTimer = v > 0 ? SAFETY.ropeBrakeDelay : 0;
    }
    if (this.governorTripped) this.peak = Math.max(this.peak, Math.abs(v));
    this.prevV = v; this.prevX = x;
    // A tripped governor jaw keeps pulling the wedges in whenever the car moves down.
    if (this.governorTripped && this.gearEnabled && !this.gearEngaged && v < -0.3) {
      this.gearTimer -= dt;
      if (this.gearTimer <= 0) { this.gearEngaged = true; this.onTrip('gear'); }
    }
    if (this.governorTripped && this.ropeBrakeEnabled && !this.ropeBrakeOn && v > 0.05) {
      this.rbTimer -= dt;
      if (this.rbTimer <= 0) { this.ropeBrakeOn = true; this.onTrip('rope-brake'); }
    }
    if (!this.finalLimit && (x < -SAFETY.finalLimit || x > TRAVEL + SAFETY.finalLimit)) { this.finalLimit = true; this.onTrip('final-limit'); }
    if (!doorsLocked && !relevelling && !this.unintended && distFromFloor > SAFETY.unintendedMove) { this.unintended = true; this.onTrip('unintended'); }
  }
  /** Closed means the drive and brake may be energised. Doors are checked by the controller. */
  get chainClosed() { return !(this.governorTripped || this.gearEngaged || this.ropeBrakeOn || this.finalLimit || this.eStop || this.pitStop || this.unintended); }
  get openContacts(): string[] {
    const o: string[] = [];
    if (this.governorTripped) o.push('Governor switch');
    if (this.gearEngaged) o.push('Safety gear switch');
    if (this.ropeBrakeOn) o.push('Rope brake switch');
    if (this.finalLimit) o.push('Final limit switch');
    if (this.eStop) o.push('Emergency stop');
    if (this.pitStop) o.push('Pit stop switch');
    if (this.unintended) o.push('Unintended movement');
    return o;
  }
  reset() {
    this.governorTripped = this.gearEngaged = this.ropeBrakeOn = this.finalLimit = this.unintended = false;
    this.gearTimer = this.rbTimer = this.peak = 0;
  }
}
