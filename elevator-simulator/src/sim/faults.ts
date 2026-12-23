import type { Simulation } from './simulation';

export type PartId = 'brake' | 'ropes' | 'motor' | 'doors' | 'sensors' | 'fuelFilter' | 'genBattery' | 'resistor' | 'fuse';
export type FaultId = 'brakePads' | 'oilyRopes' | 'hotMotor' | 'stuckDoor' | 'badSensor' | 'brokenStrand' | 'cloggedFilter' | 'deadBattery' | 'failedResistor' | 'blownFuse';

export interface FaultDef {
  id: FaultId; name: string; part: PartId; perCar: boolean;
  symptoms: string; // what the player can see, hear and measure
  apply(s: Simulation, car: number): void; active(s: Simulation, car: number): boolean;
}
export const FAULTS: FaultDef[] = [
  { id: 'brakePads', name: 'Worn brake pads', part: 'brake', perCar: true, symptoms: 'The car creeps after stopping, the pads look thin and the brake squeals.',
    apply: (s, c) => { s.cars[c].brake.pads = 0.07; }, active: (s, c) => s.cars[c].brake.pads < 0.25 },
  { id: 'oilyRopes', name: 'Oily ropes', part: 'ropes', perCar: true, symptoms: 'The sheave turns faster than the ropes, stops drift off level and the slip limit falls.',
    apply: (s, c) => { s.cars[c].hoist.muScale = 0.38; }, active: (s, c) => s.cars[c].hoist.muScale < 0.9 },
  { id: 'hotMotor', name: 'Overheated motor', part: 'motor', perCar: true, symptoms: 'The cooling fan is silent, winding temperature climbs and the drive trips.',
    apply: (s, c) => { s.cars[c].motor.coolingBlocked = true; s.cars[c].motor.temp = Math.max(s.cars[c].motor.temp, 104); }, active: (s, c) => s.cars[c].motor.coolingBlocked },
  { id: 'stuckDoor', name: 'Stuck door', part: 'doors', perCar: true, symptoms: 'The doors stall part way, reopen and the car goes out of service.',
    apply: (s, c) => { s.cars[c].doors.jam = true; s.cars[c].doors.retries = 0; }, active: (s, c) => s.cars[c].doors.jam },
  { id: 'badSensor', name: 'Bad floor sensor', part: 'sensors', perCar: true, symptoms: 'The car stops 45 mm out of level at some floors although the controller reads zero error.',
    apply: (s, c) => { for (let f = 1; f < 12; f += 2) s.cars[c].sensorError[f] = 0.045; }, active: (s, c) => s.cars[c].sensorError.some((e) => e !== 0) },
  { id: 'brokenStrand', name: 'Broken rope strand', part: 'ropes', perCar: true, symptoms: 'Broken wires stand out from one rope, it ticks over the sheave and the car bounces more.',
    apply: (s, c) => { s.cars[c].hoist.strandFactor = 0.8; }, active: (s, c) => s.cars[c].hoist.strandFactor < 1 },
  { id: 'cloggedFilter', name: 'Clogged fuel filter', part: 'fuelFilter', perCar: false, symptoms: 'The generator starts slowly, bogs down and loses frequency under load.',
    apply: (s) => { s.power.gen.filterClog = 0.85; }, active: (s) => s.power.gen.filterClog > 0.3 },
  { id: 'deadBattery', name: 'Dead generator battery', part: 'genBattery', perCar: false, symptoms: 'The starter only clicks and the battery reads far below 24 V.',
    apply: (s) => { s.power.gen.batteryDead = true; s.power.gen.battery = 0; }, active: (s) => s.power.gen.batteryDead },
  { id: 'failedResistor', name: 'Failed braking resistor', part: 'resistor', perCar: false, symptoms: 'On generator power, DC bus voltage climbs and a regenerating drive trips.',
    apply: (s) => { s.power.resistorFailed = true; }, active: (s) => s.power.resistorFailed },
  { id: 'blownFuse', name: 'Blown fuse', part: 'fuse', perCar: true, symptoms: 'One car goes dark: no controller lights, no doors, brake clamped.',
    apply: (s, c) => { s.cars[c].fuseOk = false; }, active: (s, c) => !s.cars[c].fuseOk },
];

export interface PartDef { id: PartId; name: string; perCar: boolean; cost: number; measure(s: Simulation, car: number): string; service(s: Simulation, car: number): void; }
export const PARTS: PartDef[] = [
  { id: 'brake', name: 'Brake pads', perCar: true, cost: 220, measure: (s, c) => `Pad thickness ${(s.cars[c].brake.pads * 8).toFixed(1)} mm of 8.0, holds ${(s.cars[c].brake.capacity() || 0).toFixed(0)} N·m now`,
    service: (s, c) => { const b = s.cars[c].brake; b.pads = 1; b.failed = false; } },
  { id: 'ropes', name: 'Suspension ropes', perCar: true, cost: 380, measure: (s, c) => { const h = s.cars[c].hoist; return `${h.ropesIntact} of ${s.cars[c].p.ropeCount} intact, strand area ${(h.strandFactor * 100).toFixed(0)} %, friction ${(s.cars[c].p.mu * h.muScale).toFixed(3)}, wear ${(h.wear * 100).toFixed(0)} %`; },
    service: (s, c) => { const e = s.cars[c], h = e.hoist; const hadNone = h.ropesIntact === 0; h.ropesIntact = e.p.ropeCount; h.strandFactor = 1; h.muScale = 1; h.wear = 0; if (hadNone) h.teleport(Math.max(0, h.x), e.load); else h.settle(e.load); e.rebaseEncoder(); } },
  { id: 'motor', name: 'Motor cooling fan', perCar: true, cost: 160, measure: (s, c) => `Winding ${s.cars[c].motor.temp.toFixed(0)} °C, airflow ${s.cars[c].motor.coolingBlocked ? '0.3' : '4.1'} m/s`,
    service: (s, c) => { const m = s.cars[c].motor; m.coolingBlocked = false; m.temp = Math.min(m.temp, 80); } },
  { id: 'doors', name: 'Door track and rollers', perCar: true, cost: 130, measure: (s, c) => `Stalled closings ${s.cars[c].doors.retries}, closing force ${s.cars[c].doors.jam ? 148 : 62} N`,
    service: (s, c) => { const e = s.cars[c]; e.doors.jam = false; e.doors.retries = 0; e.outOfService = false; e.doorTimer = 1; } },
  { id: 'sensors', name: 'Landing sensors', perCar: true, cost: 110, measure: (s, c) => `Last stop error by tape ${(s.cars[c].lastStopError * 1000).toFixed(1)} mm, controller reads ${((s.cars[c].est - s.cars[c].estFloor * 3.5) * 1000).toFixed(1)} mm`,
    service: (s, c) => { s.cars[c].sensorError.fill(0); } },
  { id: 'fuse', name: 'Control fuse', perCar: true, cost: 25, measure: (s, c) => `Voltage after the fuse ${s.cars[c].fuseOk && s.power.live ? 230 : 0} V`,
    service: (s, c) => { s.cars[c].fuseOk = true; } },
  { id: 'fuelFilter', name: 'Fuel filter', perCar: false, cost: 45, measure: (s) => `Pressure drop ${(0.08 + s.power.gen.filterClog * 0.7).toFixed(2)} bar (limit 0.30)`, service: (s) => { s.power.gen.filterClog = 0; } },
  { id: 'genBattery', name: 'Generator battery', perCar: false, cost: 140, measure: (s) => `${s.power.gen.batteryVolts.toFixed(1)} V (healthy above 24.0)`, service: (s) => { s.power.gen.batteryDead = false; s.power.gen.battery = 1; } },
  { id: 'resistor', name: 'Braking resistor', perCar: false, cost: 190, measure: (s) => `Resistance ${s.power.resistorFailed ? 'open circuit' : '24.0 Ω'}, element ${s.power.resistorTemp.toFixed(0)} °C`, service: (s) => { s.power.resistorFailed = false; s.power.resistorHot = false; } },
];
