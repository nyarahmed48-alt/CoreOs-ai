// Gameplay data for each vehicle (models come from Blender: Exports/Vehicles/Game/<id>.glb).
// All brands and models are original.
export const CARS = {
  meridian: { name: 'Corvan Meridian', cls: 'Taxi sedan', price: 0, mass: 1550, kw: 135, nm: 260, idle: 800, redline: 6300,
    gears: [3.6, 2.2, 1.5, 1.12, 0.89, 0.72], final: 3.9, drive: 'FWD', mu: 1.0, cg: 0.55, wf: 0.6, brake: 1.0, lock: 0.62,
    cda: 0.68, sound: 'i4', taxiBonus: 1.25, desc: 'Comfortable, frugal and built for the taxi rank.' },
  wren: { name: 'Kestrel Wren', cls: 'Hatchback', price: 7000, mass: 1250, kw: 125, nm: 240, idle: 850, redline: 6800,
    gears: [3.5, 2.1, 1.45, 1.1, 0.88, 0.74], final: 4.1, drive: 'FWD', mu: 1.05, cg: 0.52, wf: 0.62, brake: 1.0, lock: 0.66,
    cda: 0.62, sound: 'i4t', arb: 1.2, rollF: 0.55, desc: 'Light and eager hot hatch that darts through traffic.' },
  mote: { name: 'Kestrel Mote', cls: 'Compact city car (electric)', price: 5000, mass: 1050, kw: 85, nm: 230, idle: 0, redline: 12000,
    gears: [1], final: 9.0, drive: 'RWD', mu: 0.98, cg: 0.55, wf: 0.5, brake: 0.95, lock: 0.72, cda: 0.6, sound: 'ev',
    arb: 1.1, desc: 'Silent electric runabout. Instant torque, tiny turning circle.' },
  haul: { name: 'Corvan Haul', cls: 'Commercial van', price: 9000, mass: 2300, kw: 120, nm: 400, idle: 750, redline: 4600,
    gears: [4.2, 2.5, 1.6, 1.15, 0.9, 0.72], final: 3.7, drive: 'RWD', mu: 0.9, cg: 0.85, wf: 0.55, brake: 0.85, lock: 0.6,
    cda: 1.2, sound: 'diesel', arb: 0.7, shift: 0.3, desc: 'Diesel workhorse. Slow, tall and leans in the corners.' },
  ridge: { name: 'Brannock Ridge', cls: 'Pickup truck', price: 15000, mass: 2350, kw: 300, nm: 560, idle: 650, redline: 6000,
    gears: [4.0, 2.5, 1.6, 1.2, 1.0, 0.8], final: 3.4, drive: 'AWD', mu: 0.95, cg: 0.8, wf: 0.56, brake: 0.9, lock: 0.58,
    cda: 1.05, sound: 'v8na', arb: 0.8, desc: 'Big naturally aspirated V8 and four-wheel drive.' },
  sable: { name: 'Corvan Sable', cls: 'Mid-size sedan', price: 12000, mass: 1580, kw: 168, nm: 250, idle: 750, redline: 6600,
    gears: [5.25, 3.03, 1.95, 1.46, 1.22, 1.0, 0.81, 0.67], final: 2.8, drive: 'FWD', mu: 1.0, cg: 0.55, wf: 0.60, brake: 1.0, lock: 0.62,
    cda: 0.62, sound: 'i4', taxiBonus: 1.1, desc: 'Smooth, quiet family sedan with a wood-trimmed cabin and floating screen.' },
  crest: { name: 'Brannock Crest', cls: 'Mid-size crossover', price: 16000, mass: 1900, kw: 186, nm: 380, idle: 750, redline: 6300,
    gears: [4.7, 2.99, 2.15, 1.77, 1.52, 1.28, 1.0, 0.85], final: 3.2, drive: 'AWD', mu: 0.98, cg: 0.68, wf: 0.58, brake: 1.0, lock: 0.6,
    cda: 0.9, sound: 'i4t', taxiBonus: 1.15, desc: 'Roomy crossover with a tall portrait touchscreen and all-wheel drive.' },
  atlas: { name: 'Brannock Atlas', cls: 'SUV', price: 19000, mass: 2150, kw: 260, nm: 500, idle: 700, redline: 6200,
    gears: [4.7, 3.1, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], final: 3.3, drive: 'AWD', mu: 1.0, cg: 0.72, wf: 0.54, brake: 1.0, lock: 0.6,
    cda: 0.95, sound: 'i6', desc: 'Turbo straight-six family SUV with all-wheel drive.' },
  solenne: { name: 'Veyra Solenne S', cls: 'Luxury sports sedan', price: 34000, mass: 1850, kw: 460, nm: 800, idle: 700, redline: 7000,
    gears: [4.7, 3.1, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], final: 3.15, drive: 'AWD', mu: 1.15, cg: 0.5, wf: 0.53, brake: 1.15, lock: 0.6,
    cda: 0.62, sound: 'v8tt', arb: 1.3, shift: 0.12, desc: 'VX8 4.0 twin-turbo V8. A luxury limousine that hunts supercars.' },
  aurelle: { name: 'Veyra Aurelle', cls: 'Luxury limousine', price: 48000, mass: 2350, kw: 440, nm: 850, idle: 600, redline: 6500,
    gears: [4.7, 3.1, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], final: 2.9, drive: 'RWD', mu: 1.05, cg: 0.52, wf: 0.52, brake: 1.05, lock: 0.55,
    cda: 0.7, sound: 'v12', arb: 0.9, shift: 0.2, desc: 'Silky V12 flagship. Floats over the city in silence.' },
  vanta: { name: 'Aurex Vanta', cls: 'Supercar', price: 95000, mass: 1450, kw: 600, nm: 650, idle: 1000, redline: 8700,
    gears: [3.1, 2.2, 1.7, 1.36, 1.12, 0.94, 0.79], final: 3.6, drive: 'RWD', mu: 1.3, cg: 0.4, wf: 0.42, brake: 1.3, lock: 0.52,
    cda: 0.55, down: 0.9, sound: 'v10', rollF: 0.44, arb: 1.8, shift: 0.07, desc: 'Mid-engined V10 that screams to 8,700 rpm.' },
  lyra: { name: 'Aurex Lyra GT', cls: 'Grand tourer coupe', price: 42000, mass: 1620, kw: 420, nm: 600, idle: 800, redline: 7600,
    gears: [3.9, 2.6, 1.9, 1.48, 1.2, 1.0, 0.82, 0.68], final: 3.3, drive: 'RWD', mu: 1.18, cg: 0.45, wf: 0.5, brake: 1.2, lock: 0.56,
    cda: 0.6, sound: 'v8tt', soft: 0.85, arb: 1.4, shift: 0.11, desc: 'Pillarless twin-turbo V8 coupe with a fastback roof and mesh wheels.' },
  tallis: { name: 'Veyra Tallis', cls: 'Luxury SUV', price: 38000, mass: 2400, kw: 390, nm: 750, idle: 650, redline: 6400,
    gears: [4.7, 3.1, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], final: 3.2, drive: 'AWD', mu: 1.0, cg: 0.72, wf: 0.54, brake: 1.05, lock: 0.58,
    cda: 0.95, sound: 'v8tt', soft: 1.25, arb: 1.1, desc: 'Air-sprung luxury SUV: wide dual screens, wood trim and a V8.' },
  sentinel: { name: 'Corvan Sentinel', cls: 'Police interceptor (patrol)', price: 22000, mass: 1750, kw: 300, nm: 450, idle: 750, redline: 6800,
    gears: [4.7, 3.1, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], final: 3.3, drive: 'AWD', mu: 1.08, cg: 0.55, wf: 0.56, brake: 1.15, lock: 0.6,
    cda: 0.66, sound: 'v8na', soft: 0.95, service: 'police', arb: 1.35, shift: 0.14, desc: 'Pursuit-rated sedan with light bar, siren and push bar.' },
  vigil: { name: 'Brannock Vigil', cls: 'Traffic police SUV', price: 24000, mass: 2100, kw: 300, nm: 560, idle: 700, redline: 6400,
    gears: [4.7, 3.1, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], final: 3.3, drive: 'AWD', mu: 1.02, cg: 0.7, wf: 0.54, brake: 1.12, lock: 0.6,
    cda: 0.95, sound: 'i6', soft: 1.0, arb: 1.25, shift: 0.15, service: 'police', desc: 'Traffic police SUV in yellow and blue check: light bar, push bar, room for cones and flares.' },
  warden: { name: 'Brannock Warden', cls: 'Highway service truck', price: 17000, mass: 2500, kw: 300, nm: 560, idle: 650, redline: 6000,
    gears: [4.0, 2.5, 1.6, 1.2, 1.0, 0.8], final: 3.4, drive: 'AWD', mu: 0.95, cg: 0.8, wf: 0.56, brake: 0.9, lock: 0.58,
    cda: 1.05, sound: 'v8na', soft: 1.2, service: 'dot', arb: 0.8, desc: 'Highway department pickup with amber beacons. Clears road debris and jams.' },
  medic: { name: 'Corvan Medic', cls: 'Ambulance', price: 18000, mass: 2850, kw: 290, nm: 680, idle: 700, redline: 5600,
    gears: [4.4, 2.7, 1.8, 1.4, 1.1, 0.88, 0.72], final: 3.4, drive: 'AWD', mu: 0.98, cg: 0.82, wf: 0.55, brake: 1.05, lock: 0.6,
    cda: 1.15, sound: 'v8na', soft: 1.15, arb: 1.15, shift: 0.16, service: 'medic', desc: 'Emergency ambulance with an uprated 290 kW V8, AWD and heavy-duty brakes.' },
  transit: { name: 'Corvan Transit 9', cls: 'City bus', price: 26000, mass: 9800, kw: 220, nm: 1100, idle: 600, redline: 2600,
    gears: [3.4, 1.9, 1.3, 1.0, 0.78, 0.64], final: 5.6, drive: 'RWD', mu: 0.85, cg: 1.0, wf: 0.4, brake: 0.8, lock: 0.5,
    cda: 3.2, sound: 'diesel', soft: 1.3, arb: 1.1, shift: 0.35, desc: 'Nine-metre city bus with a big diesel and a long window line. Slow, heavy and swings wide.' },
};
export const CAR_ORDER = ['meridian', 'wren', 'mote', 'sable', 'haul', 'crest', 'ridge', 'atlas', 'warden', 'medic', 'transit', 'sentinel', 'vigil', 'solenne', 'tallis', 'lyra', 'aurelle', 'vanta'];
export const DASH = { sable: 'binnacle', crest: 'classic', solenne: 'wide', aurelle: 'wide', meridian: 'classic', wren: 'binnacle', mote: 'wide', atlas: 'binnacle', vanta: 'wide', ridge: 'classic', haul: 'classic', warden: 'classic', medic: 'classic', transit: 'classic', sentinel: 'classic', vigil: 'binnacle', lyra: 'wide', tallis: 'wide' };
export const SERVICE = { police: 'sentinel', traffic: 'vigil', dot: 'warden', medic: 'medic', fire: 'warden', tow: 'warden' };
export const BOOT_TRAFFIC = ['sable', 'crest', 'meridian', 'wren', 'haul', 'atlas'];
export const TRAFFIC_TYPES = ['tallis', 'lyra', 'sable', 'crest', 'meridian', 'wren', 'mote', 'haul', 'ridge', 'atlas', 'sable', 'solenne', 'crest', 'aurelle', 'wren', 'sable', 'meridian', 'crest', 'atlas', 'mote', 'vanta', 'haul'];
export const PAINTS = ['#0d2a5c', '#0a0a0c', '#e8e8e6', '#9aa0a6', '#7a0d12', '#d9a00a', '#0f4d47', '#d2491a', '#2d3a2a', '#5b2a6e', '#1f6fb2', '#c9c1ad'];
export const RIMS = ['#2a2c30', '#c8cacc', '#0a0a0a', '#8a6a3a', '#b01818', '#e8e8e8'];
export const LEATHERS = ['#5a2410', '#0e0d0d', '#6e1212', '#c8b89a', '#28344a'];
export const UPGRADES = {
  engine: { label: 'Engine tune', steps: [0, 0.12, 0.24, 0.36], cost: [0, 2500, 6000, 12000] },
  tyres: { label: 'Sport tyres', steps: [0, 0.07, 0.14], cost: [0, 1500, 4000] },
  brakes: { label: 'Big brakes', steps: [0, 0.15, 0.3], cost: [0, 1200, 3500] },
  weight: { label: 'Weight reduction', steps: [0, 0.05, 0.1], cost: [0, 2000, 6000] },
};
