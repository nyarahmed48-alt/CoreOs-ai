import type { Game } from './game';

export interface Objective { text: string; done: (g: Game) => boolean; }
export interface Mission { id: string; title: string; brief: string; hint: string; par: number; setup: (g: Game) => void; steps: Objective[]; fail?: (g: Game) => string | null; }

/** Black out the building and leave recovery to the player. */
const dark = (g: Game) => { const p = g.sim.power; p.atsAuto = false; p.setGrid('outage'); p.gridV = 0; p.busV = 0; p.links.forEach((l) => (l.v = 0)); g.sim.settings.autoRescue = false; };
const tripDone = (floor: number, car = 0) => (g: Game) => { const c = g.sim.cars[car]; return c.floor === floor && c.state === 'idle' && c.doors.pos > 0.5 && Math.abs(c.levelError) < 0.03; };

export const MISSIONS: Mission[] = [
  { id: 'blackout', title: 'Blackout', par: 90, brief: 'The grid has failed and automatic transfer is switched off. Bring the building back by hand from the basement.', hint: 'Choke on, start, wait for 1500 rpm and 400 V, close the generator breaker, then transfer.',
    setup: (g) => { dark(g); g.player.goto({ kind: 'power' }); },
    steps: [{ text: 'Start the diesel generator', done: (g) => g.sim.power.gen.rpm > 600 }, { text: 'Reach 50 Hz and 400 V', done: (g) => g.sim.power.gen.ready }, { text: 'Close the generator breaker', done: (g) => g.sim.power.genBreaker }, { text: 'Move the transfer switch to the generator', done: (g) => g.sim.power.source === 'gen' && g.sim.power.live }, { text: 'Send a car to floor 6 to prove service', done: tripDone(5) }] },
  { id: 'trapped', title: 'Trapped passengers', par: 80, brief: 'Three people are stuck between floors in car 1. The generator battery is flat, so mains power is not coming back soon.', hint: 'The rescue battery drives the car slowly in its lighter direction. The button is on the controller cabinet and the machine room panel.',
    setup: (g) => { g.placeCar(0, 5.45); g.board(0, 3, 9); dark(g); g.sim.injectFault('deadBattery'); g.player.goto({ kind: 'machine' }); },
    steps: [{ text: 'Start the rescue drive for car 1', done: (g) => g.sim.rescue[0] }, { text: 'Bring the car level with a landing', done: (g) => Math.abs(g.sim.cars[0].levelError) < 0.02 && g.sim.cars[0].doors.pos > 0.5 }, { text: 'Get all three passengers out', done: (g) => g.sim.people.aboard(0).length === 0 }] },
  { id: 'counterweight', title: 'Out of balance', par: 120, brief: 'A contractor changed the counterweight of car 1. The motor now works hard even with a half-full car.', hint: 'The right counterweight is the empty car plus half of the rated load: 1200 + 500 = 1700 kg.',
    setup: (g) => { g.sim.setParam(0, 'cwtMass', 2450); g.benchCar = 0; g.player.goto({ kind: 'machine' }); },
    steps: [{ text: 'Put a 500 kg test load in car 1', done: (g) => g.sim.cars[0].extraLoad === 500 }, { text: 'Set the counterweight so 500 kg is balanced (±50 kg)', done: (g) => Math.abs(g.sim.cars[0].p.cwtMass - 1700) <= 50 }, { text: 'Run car 1 to floor 10', done: tripDone(9) }] },
  { id: 'slip', title: 'Slipping ropes', par: 150, brief: 'Car 1 loses position on heavy runs. Something is wrong between the sheave and the ropes.', hint: 'Compare T1/T2 with the slip limit, then measure rope friction on the Service panel.',
    setup: (g) => { g.sim.injectFault('oilyRopes', 0); g.player.goto({ kind: 'machine' }); },
    steps: [{ text: 'Load car 1 with 1000 kg', done: (g) => g.sim.cars[0].extraLoad >= 1000 }, { text: 'Find the fault and service the right part', done: (g) => g.sim.cars[0].hoist.muScale === 1 }, { text: 'Carry the 1000 kg up to floor 8 without slip', done: (g) => tripDone(7)(g) && !g.sim.cars[0].hoist.slipping && g.sim.cars[0].extraLoad >= 1000 }] },
  { id: 'rush', title: 'Rush hour on diesel', par: 260, brief: 'The grid is down for the morning rush. Serve 16 passengers on the 48 kW generator without tripping it.', hint: 'Keep staggered starts on and shed pumps or fans. Half speed also cuts the peaks.',
    setup: (g) => { const p = g.sim.power; g.warmGenerator(); p.atsAuto = false; p.setGrid('outage'); g.sim.settings.stagger = false; g.sim.settings.spawnPerMinute = 9; g.sim.settings.pattern = 'up'; for (let i = 0; i < 9; i++) g.sim.people.spawn(0, 3 + i); g.player.goto({ kind: 'power' }); },
    steps: [{ text: 'Turn on staggered starts, half speed, or shed a load', done: (g) => { const s = g.sim; return s.settings.stagger || s.settings.genSpeedCap || Object.values(s.power.shed).some(Boolean); } }, { text: 'Deliver 16 passengers', done: (g) => g.sim.people.delivered >= 16 }], fail: (g) => (g.sim.power.gen.state === 'tripped' ? `The generator tripped: ${g.sim.power.gen.tripReason}` : null) },
  { id: 'sensor', title: 'Mind the step', par: 140, brief: 'Tenants trip on a 45 mm step when car 2 stops at some floors. The controller insists it is level.', hint: 'Send car 2 to an even-numbered floor and compare the tape measurement with the controller reading.',
    setup: (g) => { g.sim.injectFault('badSensor', 1); g.player.car = 1; g.player.goto({ kind: 'floor', f: 3 }); },
    steps: [{ text: 'See it happen: send car 2 to floor 4', done: (g) => tripDone2(g, 3) }, { text: 'Service the part that lies about position', done: (g) => g.sim.cars[1].sensorError.every((e) => e === 0) }, { text: 'Stop car 2 within 5 mm at floor 6', done: (g) => tripDone(5, 1)(g) && Math.abs(g.sim.cars[1].levelError) < 0.005 }] },
  { id: 'hot', title: 'Running hot', par: 150, brief: 'Car 1 keeps tripping on motor over-temperature. Find out why before it cooks.', hint: 'Listen for the cooling fan and check airflow on the Service panel. The drive resets below 95 °C.',
    setup: (g) => { g.sim.injectFault('hotMotor', 0); g.sim.cars[0].motor.temp = 131; g.player.goto({ kind: 'machine' }); },
    steps: [{ text: 'Restore cooling to the motor of car 1', done: (g) => !g.sim.cars[0].motor.coolingBlocked }, { text: 'Reset the drive', done: (g) => !g.sim.cars[0].driveFault && !g.sim.cars[0].motor.tripped }, { text: 'Run car 1 to floor 12', done: tripDone(11) }] },
  { id: 'door', title: 'The door that gave up', par: 110, brief: 'Car 2 has taken itself out of service. Its doors stall part way and reopen.', hint: 'A stalled closing with high force points at the track and rollers.',
    setup: (g) => { g.sim.injectFault('stuckDoor', 1); const c = g.sim.cars[1]; c.outOfService = true; c.doors.retries = 3; c.doors.pos = 1; c.doors.cmd = 'open'; g.player.car = 1; g.player.goto({ kind: 'floor', f: 0 }); },
    steps: [{ text: 'Service the faulty part on car 2', done: (g) => !g.sim.cars[1].doors.jam }, { text: 'See the doors close and lock', done: (g) => g.sim.cars[1].doors.locked }, { text: 'Run car 2 to floor 5', done: tripDone(4, 1) }] },
  { id: 'manual', title: 'By hand', par: 170, brief: 'Drive car 1 with the lever. Land within 30 mm at floors 5, 9 and 2. The lever sets speed, and you judge the stop.', hint: 'The lever moves in fine steps on the Drive panel, so creep in at 5 to 10 %. At full speed the car needs about 4.5 m to stop at normal limits.',
    setup: (g) => { g.sim.cars[0].setMode('manual'); g.player.car = 0; g.player.goto({ kind: 'car', car: 0 }); },
    steps: [4, 8, 1].map((f) => ({ text: `Land at floor ${f + 1} and stop within 30 mm`, done: (g: Game) => { const c = g.sim.cars[0]; return c.mode === 'manual' && c.state === 'idle' && c.floor === f && Math.abs(c.levelError) < 0.03; } })) },
  { id: 'governor', title: 'Annual overspeed test', par: 140, brief: 'Prove that the governor and safety gear of car 1 still work, then return the car to service.', hint: 'Use “Overspeed down” in the Safety lab panel, then reset the governor and the drive.',
    setup: (g) => { g.placeCar(0, 10); g.player.goto({ kind: 'machine' }); g.openPanel('lab'); },
    steps: [{ text: 'Run the overspeed test on car 1', done: (g) => g.sim.cars[0].safety.governorTripped }, { text: 'Safety gear holds the car', done: (g) => g.sim.cars[0].safety.gearEngaged && Math.abs(g.sim.cars[0].hoist.v) < 0.02 }, { text: 'Reset the governor', done: (g) => g.sim.cars[0].safety.chainClosed }, { text: 'Bring car 1 to the lobby', done: tripDone(0) }] },
  { id: 'regen', title: 'Nowhere to go', par: 170, brief: 'On generator power, car 1 trips on over-voltage whenever it runs up empty. Energy is coming back and has nowhere to go.', hint: 'An empty car going up generates power. On diesel it must burn in the braking resistor.',
    setup: (g) => { g.warmGenerator(); g.sim.power.atsAuto = false; g.sim.power.setGrid('outage'); g.sim.injectFault('failedResistor'); g.sim.power.shed = { lights: true, fans: true, pumps: true }; g.sim.power.lightsScale = 1; g.player.goto({ kind: 'power' }); },
    steps: [{ text: 'Reproduce it: send car 1 up empty to floor 11', done: (g) => g.sim.cars[0].driveFault !== '' || g.sim.cars[0].trips > 0 }, { text: 'Service the faulty part', done: (g) => !g.sim.power.resistorFailed }, { text: 'Reset the drive of car 1', done: (g) => !g.sim.cars[0].driveFault }, { text: 'Run car 1 empty to floor 12', done: tripDone(11) }] },
  { id: 'fuel', title: 'Starved engine', par: 200, brief: 'The generator starts, then sags and trips as soon as the lifts need power.', hint: 'Low frequency under a normal load means the engine is not getting fuel. Check the filter pressure drop.',
    setup: (g) => { dark(g); g.sim.injectFault('cloggedFilter'); g.sim.power.gen.coolant = 60; g.player.goto({ kind: 'power' }); },
    steps: [{ text: 'Service the fault in the fuel system', done: (g) => g.sim.power.gen.filterClog === 0 }, { text: 'Run the building on the generator', done: (g) => g.sim.power.source === 'gen' && g.sim.power.live }, { text: 'Carry 1000 kg to floor 7 above 48 Hz', done: (g) => tripDone(6)(g) && g.sim.cars[0].extraLoad >= 1000 && g.sim.power.gen.freq > 48 }] },
  { id: 'silent', title: 'Dead car', par: 80, brief: 'Car 2 is completely dark. Car 1 is fine and the bus is live.', hint: 'Only the control circuit of one car is out. Measure after the fuse.',
    setup: (g) => { g.sim.injectFault('blownFuse', 1); g.player.car = 1; g.player.goto({ kind: 'machine' }); },
    steps: [{ text: 'Replace the failed part', done: (g) => g.sim.cars[1].fuseOk }, { text: 'Run car 2 to floor 3', done: tripDone(2, 1) }] },
];
function tripDone2(g: Game, f: number) { return tripDone2x(g, f); }
function tripDone2x(g: Game, f: number) { const c = g.sim.cars[1]; return c.floor === f && c.state === 'idle' && c.doors.pos > 0.5; }

export const TUTORIAL: { text: string; touch?: string; done: (g: Game) => boolean }[] = [
  { text: 'Drag to look around. Walk to the elevator doors with W, A, S and D, or the left stick on a touch screen.', touch: 'Drag to look around. Walk to the elevator doors with the round pad.', done: (g) => g.player.zone.kind === 'floor' && g.player.z < 2.9 },
  { text: 'Click the call button between the two elevators. Click or tap works on every machine in the building.', touch: 'Tap Call elevator, or the call button on the wall between the doors.', done: (g) => g.sim.dispatch.calls.length > 0 || g.sim.cars.some((c) => c.doors.pos > 0.2) },
  { text: 'Walk into the car when the doors open. The light curtain will hold them for you.', touch: 'When the doors open, walk in or tap Step into car.', done: (g) => g.player.zone.kind === 'car' },
  { text: 'Turn right and press a floor button on the panel, floor 6 or higher.', touch: 'Tap Choose floor and pick 6 or higher. The buttons on the car wall work too.', done: (g) => g.sim.cars.some((c) => c.carCalls.slice(5).some(Boolean) || c.hoist.x > 10) },
  { text: 'Feel the ride: the readout shows gravity plus acceleration. Now choose Shaft cutaway in the camera menu at the bottom.', done: (g) => g.player.view === 'cutaway' },
  { text: 'The counterweight always moves opposite the car, and the ropes move twice as fast. Next, choose the Machine room camera.', done: (g) => g.player.view === 'machine' },
  { text: 'Click the traction sheave, the grooved wheel, to inspect it with live values.', done: (g) => g.inspected.has('sheave') },
  { text: 'Now cause a blackout: open the Power panel and switch the grid breaker off.', done: (g) => !g.sim.power.gridBreaker || g.sim.power.grid === 'outage' },
  { text: 'The brakes clamp and emergency lights come on. Automatic transfer is starting the diesel. Wait for the building to come back.', done: (g) => g.sim.power.source === 'gen' },
  { text: 'Close the grid breaker again to finish.', done: (g) => g.sim.power.gridBreaker },
];
