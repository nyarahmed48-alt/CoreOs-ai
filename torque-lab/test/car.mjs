// Checks the inline-4, V6 and V8: firing order, power, and one cylinder failing while the others carry on.
// Usage: node torque-lab/test/car.mjs [i4|v6|v8]   (no name runs them all)
import { MultiSim, CARS, order } from '../src/engine/multi.js';
let bad = 0; const want = process.argv[2], ok = (n, c, x = '') => { if (!c) bad++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
const make = (key) => { const e = new MultiSim(CARS[key]); e.log = []; e.onEvent = (t) => e.log.push(t); e.damage = () => {}; e.run = (t) => { for (let i = 0; i < t * 120; i++) e.step(1 / 120); return e; }; e.start = () => { e.ign = true; e.starter = true; let t = 0; while (t < 5 && !(e.rpm > 600 && e.out.fired)) { e.run(0.25); t += 0.25; } e.starter = false; return t; }; return e; };
const spec = { i4: { order: [[1, 3, 4, 2]], even: 180, kw: 40, nm: 120 }, v6: { even: 120, kw: 60, nm: 180 }, v8: { even: 90, kw: 80, nm: 240 } };
for (const key of Object.keys(CARS)) {
  if (want && want !== key) continue; const S = CARS[key], q = spec[key], n = S.off.length, off = [...S.off].sort((a, b) => a - b), T = (t) => `${key}: ${t}`;
  ok(T(`${n} cylinders fire evenly, ${q.even} degrees apart`), n * q.even === 720 && off.every((v, i) => Math.abs(v - i * q.even) < 1e-9), `order ${order(S).join('-')}`); if (q.order) ok(T('firing order'), q.order.some((o) => o.join() === order(S).join()));
  const e = make(key), t = e.start(); e.run(5); const idle = e.rpm; ok(T('starts and idles'), t < 3 && idle > 650 && idle < 1150, `${t} s, ${idle.toFixed(0)} rpm`);
  { // the order in which the cylinders really burn, read from their pressures
    const seen = []; const peak = new Map(); e.throttle = 0.3; e.brake = 30; e.run(2); const c0 = e.cycles; while (e.cycles < c0 + 1) e.step(1e-4); const from = e.cycles; while (e.cycles === from) { e.step(1e-4); for (const c of e.cyl) { const m = peak.get(c.i) || [0, 0]; if (c.p > m[0]) peak.set(c.i, [c.p, e.phi]); } } for (const [i, [, a]] of [...peak].sort((a, b) => a[1][1] - b[1][1])) seen.push(i + 1); const w = order(S), k = seen.indexOf(1); ok(T('pressure peaks come in the firing order'), [...seen.slice(k), ...seen.slice(0, k)].join() === w.join(), seen.join('-')); }
  e.Tw = 370; e.Tc = 360; e.To = e.Tb = 363; e.throttle = 1; let i = 0; for (let t = 0; t < 900; t++) { i = Math.max(0, i + (e.w - 420) * 0.05); e.brake = Math.max(0, i + (e.w - 420) * 8); e.step(1 / 120); } e.run(0.5); const o = e.out;
  ok(T('pulls at 4,000 rpm'), o.power > q.kw && o.torque > q.nm, `${o.torque.toFixed(0)} Nm, ${o.power.toFixed(0)} kW`); ok(T('kW = Nm x rpm / 9549'), Math.abs((o.torque * o.rpm) / 9549 - o.power) < 1e-6);
  const im = e.cyl.map((c) => c.out.imep); ok(T('cylinders share the work'), Math.min(...im) > 0.9 * Math.max(...im), im.map((v) => (v / 1e5).toFixed(1)).join(' ') + ' bar');
  { const t0 = performance.now(); e.run(1); const ms = (performance.now() - t0) / 60; ok(T('cost per frame'), ms < 6, `${ms.toFixed(2)} ms`); }
  e.throttle = 0; e.brake = 0; e.run(8); const before = e.rpm; e.cyl[1].hw.coil = 0; e.run(4); ok(T('one dead coil: only that cylinder misses, and it idles lower'), e.cyl.every((c, k) => c.out.fired === (k !== 1)) && e.rpm < before, `${before.toFixed(0)} to ${e.rpm.toFixed(0)} rpm`);
  { const b = make(key); b.oil = 0; b.start(); b.throttle = 0.6; b.brake = 60; let t = 0; while (!b.seized && t < 60) { b.run(1); t++; } ok(T('no oil: seizes'), !!b.seized, `${t} s`); }
}
console.log(bad ? `${bad} FAILED` : 'All car engine checks passed'); process.exit(bad ? 1 : 0);
