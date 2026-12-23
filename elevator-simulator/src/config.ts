/** Every tunable number in the simulator lives here. Units are in the comments. */

export const SIM = {
  dt: 1 / 240, // s, fixed physics step
  maxStepsPerFrame: 96, // steps, protects slow devices from a spiral of death
};

export const BUILDING = {
  floors: 12, // count
  floorHeight: 3.5, // m
  pitDepth: 1.9, // m below the lowest landing
  overhead: 5.2, // m from the top landing to the sheave centre line (rope length allowance)
  shaftX: [-1.45, 1.45], // m, centre of each shaft
};
export const TRAVEL = (BUILDING.floors - 1) * BUILDING.floorHeight; // m

export interface ElevatorParams {
  g: number; carMass: number; ratedLoad: number; cwtMass: number;
  ratedSpeed: number; speedLimit: number; accel: number; jerk: number;
  roping: 1 | 2; sheaveRadius: number; inertia: number;
  ropeCount: number; mu: number; wrapDeg: number; driveEff: number; motorPower: number;
  compChain: boolean; ropeMass: boolean; guideFriction: boolean; airDrag: boolean;
}

export const DEFAULTS: ElevatorParams = {
  g: 9.81, // m/s²
  carMass: 1200, // kg, empty car
  ratedLoad: 1000, // kg
  cwtMass: 1700, // kg = car + 50 % of load
  ratedSpeed: 2.5, // m/s, contract speed, sets the governor trip point
  speedLimit: 2.5, // m/s, drive speed setting
  accel: 1.0, // m/s²
  jerk: 1.2, // m/s³
  roping: 2, // 2:1
  sheaveRadius: 0.25, // m
  inertia: 15, // kg·m², motor + sheave
  ropeCount: 6, // ropes
  mu: 0.2, // effective friction, groove effect included
  wrapDeg: 180, // degrees
  driveEff: 0.85, // electrical <-> mechanical
  motorPower: 13000, // W, rated shaft power
  compChain: true,
  ropeMass: true,
  guideFriction: true,
  airDrag: true,
};

export const ROPE = {
  area: 3.9e-5, // m², metallic area of one 10 mm rope
  E: 9.0e10, // Pa, effective modulus of stranded rope
  termination: 2.2e6, // N/m, hitch spring per rope
  zeta: 0.12, // damping ratio at the reference mass
  refMass: 300, // kg, reference mass for the damping ratio
  linear: 0.37, // kg/m per rope
  kineticRatio: 0.92, // kinetic / static friction
  cableLinear: 0.9, // kg/m, travelling cable
  wearPerJoule: 4e-9, // wear fraction per J of slip heat
};

export const LOSSES = {
  guideCoulomb: 110, // N per moving mass, roller guides
  guideViscous: 18, // N·s/m
  drag: 7.5, // N/(m/s)², car in a shaft
  bearing: 3, // N·m, sheave bearings
};

export const MOTOR = {
  peakRatio: 2.6, // peak / rated torque
  copperLossRated: 1150, // W at rated torque
  torquePerAmp: 21, // N·m/A rms
  heatCapacity: 14000, // J/K
  coolingRes: 0.052, // K/W to the machine room
  tripTemp: 130, // °C
  resetTemp: 95, // °C
  ambient: 24, // °C
};

export const SPEED_LOOP = {
  kp: 620, // N·m per rad/s
  ki: 1500, // N·m per rad
  kPos: 2.6, // 1/s, position loop
  releveSpeed: 0.06, // m/s
  relevelBand: 0.006, // m, start re-levelling beyond this
  levelTolerance: 0.005, // m
  doorZone: 0.2, // m
  sensorZone: 0.28, // m, landing sensor range
  inspectionSpeed: 0.5, // m/s
  rescueSpeed: 0.3, // m/s
  homingSpeed: 0.6, // m/s
};

export const BRAKE = {
  torque: 1850, // N·m, new pads, cold
  liftDelay: 0.18, // s
  dropDelay: 0.09, // s
  heatCapacity: 9000, // J/K
  coolingRes: 0.12, // K/W
  fadeStart: 160, // °C
  fadeFull: 420, // °C
  fadeMin: 0.35, // remaining friction when fully faded
  wearPerJoule: 2.0e-9, // pad fraction per J
};

export const SAFETY = {
  overspeedRatio: 1.15, // × rated speed
  gearDelay: 0.035, // s, governor jaw to wedge contact
  gearDecel: 0.5, // g, free-fall deceleration the wedges are set for
  ropeBrakeForce: 9500, // N on the ropes
  ropeBrakeDelay: 0.06, // s
  finalLimit: 0.18, // m beyond the terminal landing
  bufferGap: 0.5, // m beyond the terminal landing
  bufferStroke: 0.5, // m
  bufferC: 5200, // N/(m/s)², orifice constant
  bufferSpring: 2500, // N/m, plunger return
  bufferStop: 3.0e6, // N/m, solid end stop
  unintendedMove: 0.25, // m with doors unlocked
};

export const DOORS = {
  openTime: 1.4, // s
  closeTime: 2.0, // s
  dwell: 2.2, // s
  power: 400, // W while moving
};

export const POWER = {
  vLine: 400, // V
  freq: 50, // Hz
  gridImpedance: 6e-7, // per-unit drop per W
  lights: 6000, // W, building lighting
  fans: 2500, // W, ventilation
  pumps: 4500, // W, water pumps
  controls: 500, // W, controllers and signalling
  dcNominal: 650, // V, drive DC link
  dcCap: 0.009, // F
  dcChopOn: 725, // V
  dcTripHigh: 800, // V
  dcTripLow: 430, // V
  resistorOhm: 24, // Ω
  resistorHeat: 620, // J/K
  resistorCooling: 15, // W/K
  resistorTrip: 560, // °C
  transferTime: 0.6, // s
  gridLossDelay: 1.5, // s
  gridReturnDelay: 12, // s
  genAbsorb: 2000, // W the drives may push into the engine
  rescueCapacity: 1.6e6, // J
  emergencyCapacity: 7.2e5, // J, emergency lights
  emergencyLoad: 120, // W
};

export const GEN = {
  ratedW: 48000, // W
  poles: 4,
  rpm: 1500, // rpm
  idleRpm: 900, // rpm
  inertia: 3.4, // kg·m²
  altEff: 0.92,
  maxTorque: 385, // N·m
  friction: 14, // N·m
  frictionViscous: 0.05, // N·m·s
  govKp: 0.055, // rack per rad/s
  govKi: 0.075, // rack per rad
  rackLag: 0.09, // s
  avrTau: 0.35, // s
  crankTorque: 95, // N·m
  crankPower: 3200, // W from the battery
  crankLimit: 12, // s
  batteryJ: 260000, // J
  tank: 120, // L
  fuelIdle: 1.6 / 3600, // L/s
  fuelPerJ: 0.27 / 3.6e6, // L per J of electricity
  overloadTrip: 0.15, // s, integral of (P/Prated − 1)
  underHz: 45, overHz: 55, // Hz
  reverseW: -5500, // W
  coolantTrip: 103, // °C
  oilTrip: 1.2, // bar
  warmTime: 3.5, // s at idle
  cooldown: 8, // s
};

export const PASSENGER = {
  walk: 1.4, // m/s
  minMass: 48, maxMass: 112, // kg
  patience: 75, // s
  playerMass: 75, // kg
};

export const ECONOMY = {
  startMoney: 1500, // €
  fare: 24, // € per passenger served promptly
  slowFare: 10, // € after a long wait
  energyPrice: 0.32, // €/kWh
  exportPrice: 0.12, // €/kWh
  fuelPrice: 1.7, // €/L
  dayLength: 240, // s of simulation
  wrongPart: 60, // € for servicing a healthy part
};
