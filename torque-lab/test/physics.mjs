// Checks the engine physics against theory and against how a real engine fails.
// Usage: node torque-lab/test/physics.mjs
import { EngineSim, SPEC, VD, volume, pinHeight, rodAngle, camLift, camSlope, drop, dDrop } from '../src/engine/physics.js';
let bad = 0;
const ok = (n, c, x = '') => { if (!c) bad++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const run = (e, s) => { for (let i = 0; i < s * 120; i++) e.step(1 / 120); };
const wire = (e) => { e.log = []; e.onEvent = (t) => e.log.push(t); e.damage = (w, a) => { if (w in e.hw.w) e.hw.w[w] = Math.min(1, e.hw.w[w] + a); }; return e; };
const start = () => { const e = wire(new EngineSim()); e.Tw = 370; e.Tc = 360; e.To = e.Tb = 363; e.ign = true; e.starter = true; run(e, 1.2); e.starter = false; run(e, 2); return e; };
const until = (e, f, s) => { let t = 0; while (!f(e) && t < s) { run(e, 1); t++; } return t; };
const RAD = Math.PI / 180, l = SPEC.rod, r = SPEC.stroke / 2;

// Geometry
let gap = 0, slope = 0;
for (let d = 0; d < 720; d += 0.5) {
  const a = d * RAD, pin = [0, pinHeight(a)], b = rodAngle(a), big = [pin[0] + l * Math.sin(b), pin[1] - l * Math.cos(b)];
  gap = Math.max(gap, Math.hypot(big[0] - r * Math.sin(a), big[1] - r * Math.cos(a)));
  slope = Math.max(slope, Math.abs((drop(a + 1e-5) - drop(a - 1e-5)) / 2e-5 - dDrop(a)));
}
ok('rod stays on the crankpin at every angle', gap < 1e-9, `${(gap * 1e6).toExponential(1)} um`);
ok('piston speed matches its position', slope < 1e-8);
ok('stroke is exact', near(pinHeight(0) - pinHeight(Math.PI), SPEC.stroke, 1e-12) && near((volume(Math.PI) - volume(0)) / VD, 1, 1e-9), `${(VD * 1e6).toFixed(1)} cc`);
let convex = 1; for (let u = -1.2; u < 1.2; u += 0.004) { const c = SPEC.cam.base + camLift(u) + (camSlope(u + 1e-4) - camSlope(u - 1e-4)) / 2e-4; convex = Math.min(convex, c); }
ok('cam lobe has no hollow a flat bucket would miss', convex > 0.002, `tightest radius ${(convex * 1000).toFixed(1)} mm`);

// Healthy running
let e = start(); run(e, 9);
ok('starts and settles to idle', near(e.rpm, SPEC.idle, 220), `${e.rpm.toFixed(0)} rpm`);
e.throttle = 1; const curve = [];
for (const b of [28, 34, 38]) { e.brake = b; run(e, 11); curve.push([e.rpm | 0, +e.out.torque.toFixed(1), +e.out.power.toFixed(2)]); ok(`shaft torque settles to a ${b} Nm brake`, near(e.out.torque, b, 1.2), curve.at(-1).join(', ')); }
ok('more load means less speed', curve[0][0] > curve[1][0] && curve[1][0] > curve[2][0]);
ok('power = torque x rpm / 9549', near(e.out.power, (e.out.torque * e.out.rpm) / 9549, 1e-9));
ok('efficiency is that of a petrol engine', e.out.eff > 0.24 && e.out.eff < 0.38, `${(e.out.eff * 100).toFixed(0)}%`);
ok('peak pressure is realistic', e.out.peak > 45e5 && e.out.peak < 95e5, `${(e.out.peak / 1e5).toFixed(0)} bar`);
{ const f0 = e.fuel; run(e, 5); const used = ((f0 - e.fuel) * 0.745) / 5; ok('tank empties at the fuel rate shown', near(used / e.out.fuel, 1, 0.1), `${(e.out.fuel * 3.6e6).toFixed(0)} g/h`); }
{ const w = e.w, p0 = e.phi; e.stepAngle(1); ok('steps by an exact crank angle', near((e.phi - p0 + 720) % 720, 1, 0.01) && near(e.w, w, 6)); }
{ const a = start(), b = start(); a.throttle = b.throttle = 0.5; a.brake = b.brake = 15; run(a, 3); for (let i = 0; i < 3 * 120 * 100; i++) b.step(0.01 / 120); ok('slow motion at 1% gives the same engine', near(a.rpm / b.rpm, 1, 0.03), `${a.rpm.toFixed(0)} and ${b.rpm.toFixed(0)} rpm`); }

// Faults
const fault = (n, set, test, s = 6) => { const q = start(); q.throttle = 0.4; q.brake = 10; run(q, 2); set(q); run(q, s); ok(n, test(q), `rpm ${q.rpm.toFixed(0)}`); return q; };
fault('no spark: stops', (q) => (q.hw.coil = 0), (q) => q.rpm < 5, 9);
fault('no fuel: stops', (q) => (q.fuel = 0), (q) => q.rpm < 5, 9);
fault('tired plug: misfires', (q) => (q.hw.w.plug = 0.55), (q) => q.misfires > 0.08);
fault('spark plug missing: no compression', (q) => (q.hw.plug = 0), (q) => q.rpm < 5, 9);
{ const good = start(), poor = start(); for (const q of [good, poor]) { q.throttle = 1; run(q, 3); q.brake = 18; } Object.assign(poor.hw.w, { rings: 1, liner: 1, seats: 0.9 }); run(good, 9); run(poor, 9); ok('worn rings and seats lose power and burn oil', poor.out.power < good.out.power * 0.9 && poor.oilBurn > 0.02, `${good.out.power.toFixed(1)} to ${poor.out.power.toFixed(1)} kW`); }
{ const q = fault('no oil pump: pressure gone', (x) => { x.hw.oilPump = 0; }, (x) => x.oilP < 3e4); const t = until(q, (x) => x.seized || x.rpm < 5, 240); ok('no oil: bearings run hot and it seizes', t < 240 && q.Tb > 440 && q.seized === 'bearings', `${t} s, bearings ${(q.Tb - 273).toFixed(0)} C, ${q.seized || 'stalled'}`); }
{ const q = start(); q.throttle = 0.4; q.brake = 18; q.heatRate = 10; q.coolant = 0; until(q, (x) => x.Tw > 480, 90); ok('no coolant: overheats', q.Tw > 480 && q.log.length > 0, `${(q.Tw - 273).toFixed(0)} C`); }
{ const q = start(); q.throttle = 0.4; q.brake = 18; q.heatRate = 10; run(q, 45); ok('with coolant: stays cool', q.Tw < 400 && q.coolant > 1.5, `${(q.Tw - 273).toFixed(0)} C`); }
{ const q = start(); q.throttle = 0.4; q.brake = 18; q.heatRate = 10; q.hw.belt = 0; until(q, (x) => x.coolant < 1.2, 120); ok('no belt: coolant boils away', q.coolant < 1.2); }
{ const q = start(); q.throttle = 0.5; q.brake = 15; q.hw.c.rod = 0.05; const t = until(q, (x) => x.seized, 60); ok('loose rod bolts: big end fails', q.seized === 'rod', `${t} s`); }
{ const q = wire(new EngineSim()); q.cam = 120; q.starter = true; run(q, 3); ok('valve timing far out: piston bends a valve', q.bent.I || q.bent.E); }
{ const q = wire(new EngineSim()); q.hw.flywheel = 0; q.starter = true; run(q, 2); ok('no flywheel: starter has nothing to turn', q.rpm === 0); }
console.log(bad ? `${bad} FAILED` : 'All physics checks passed'); process.exit(bad ? 1 : 0);
