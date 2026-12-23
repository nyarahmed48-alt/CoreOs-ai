// Checks the portable generator: engine, governor, alternator, regulator and protection acting on each other.
// Usage: node torque-lab/test/generator.mjs [run|load|fault|heat]   (no name runs them all)
import { Genset, GEN, TANK } from '../src/generator/genset.js';
let bad = 0; const want = process.argv[2], ok = (n, c, x = '') => { if (!c) bad++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); }, near = (a, b, t) => Math.abs(a - b) <= t;
const make = (warm = true) => {
  const g = new Genset(), s = g.sim; g.log = []; s.onEvent = (t) => g.log.push(t); s.damage = (w, a) => { if (w === 'stator') { g.hw.w.stator += a; if (g.hw.w.stator >= 1) g.hw.burnt = 1; } else if (w in s.hw.w) s.hw.w[w] = Math.min(1, s.hw.w[w] + a); };
  if (warm) { s.Tw = 390; s.To = s.Tb = 340; } g.sw = true; g.run_ = (t) => { for (let i = 0; i < t * 120; i++) g.step(1 / 120); return g; }; g.start = () => { let n = 0; while (n < 5 && !(s.out.fired && s.rpm > 1500)) { g.yank(); g.run_(2.2); n++; } return n; }; return g;
};
const load = (g, o) => { (o.lamps ?? []).forEach((v, i) => (g.lamps[i].on = v)); if (o.a !== undefined) g.heaters[0].on = o.a; if (o.b !== undefined) g.heaters[1].on = o.b; if (o.m !== undefined) g.run = o.m; return g; }, all = [true, true, true, true];
const say = (g) => { const o = g.out; return `${g.sim.rpm.toFixed(0)} rpm, ${o.hz.toFixed(1)} Hz, ${o.v.toFixed(0)} V, ${o.i.toFixed(1)} A`; };
const tests = {
  run() {
    { const g = make(false), n = g.start(); ok('cold: will not start without the choke', n === 5 && g.sim.rpm < 50); g.choke = true; ok('cold: starts on the choke', g.start() < 4, say(g)); }
    { const g = make(); g.sw = false; g.start(); ok('engine switch off: no spark, no start', g.sim.rpm < 50); }
    const g = make(); g.start(); g.run_(3); let o = g.out; ok('settles just above 50 Hz with no load', o.hz > 51 && o.hz < 54 && near(o.v, 230, 8), say(g));
    ok('frequency = rpm x poles / 120', near(o.hz, (g.sim.rpm * 2) / 120, 1e-9) && near(g.mv.hz, o.hz, 0.8), `measured from the waveform ${g.mv.hz.toFixed(1)} Hz`);
    g.poles = 4; g.set = 1500; g.run_(9); ok('4-pole rotor makes 50 Hz at half the speed', g.sim.rpm < 1750 && g.out.hz > 48 && near(g.mv.hz, g.out.hz, 1), say(g));
    { const q = make(); q.start(); q.battery.soc = 0.4; q.run_(8); ok('12 V side charges the battery through its rectifier', q.m12 > 0.5 && q.m12 < 9 && q.battery.soc > 0.4, `${q.m12.toFixed(1)} A`); }
    { const q = make(); q.start(); load(q, { lamps: all }); q.run_(1); const t = performance.now(); q.run_(5); const ms = (performance.now() - t) / 300; ok('cost per frame', ms < 3, `${ms.toFixed(2)} ms`); }
    { const q = make(); q.start(); q.tap = false; let t = 0; while (q.sim.rpm > 100 && t < 200) { q.run_(1); t++; } ok('fuel tap closed: runs on what is in the carburettor, then stops', t > 10 && t < 150, `${t} s`); ok('fuel is not lost', near(q.tank + q.sim.fuel, TANK, 0.03)); }
  },
  load() {
    const g = make(); g.start(); g.run_(3); const f = [g.sim.rpm], gx = [g.gx]; for (const o of [{ lamps: all }, { a: true }, { a: false, b: true }]) { load(g, o); g.run_(4); f.push(g.sim.rpm); gx.push(g.gx); if (o.b) ok('voltage holds within 6% at 1900 W', near(g.out.v, 230, 14), say(g)); }
    ok('each added load slows it a little and the governor opens up', f[2] < f[1] && f[3] < f[2] && gx[3] > gx[2], f.map((x) => x.toFixed(0)).join(', ') + ' rpm');
    { const o = g.out, m = g.Tavg * g.sim.w; ok('shaft power = electrical power + losses', m > o.w && m < o.w * 1.25 && o.w > 1700, `${m.toFixed(0)} W in, ${o.w.toFixed(0)} W out`); }
    { const before = g.sim.rpm; load(g, { a: true, m: true }); g.run_(6); const o = g.out; ok('overload: speed, frequency and voltage all drop', g.sim.rpm < before - 150 && o.hz < 49 && o.v < 222, say(g)); let t = 0; while (g.B.on && t < 120) { g.run_(1); t++; } ok('then the breaker trips on heat', !g.B.on && g.B.why === 'thermal', `after ${t + 6} s`); g.run_(1); ok('and the engine recovers', g.sim.rpm > 2950 && g.out.i < 0.1, say(g)); ok('it will not reset until it has cooled', g.resetBreaker() === false); g.run_(30); load(g, { a: false, b: false, m: false }); ok('then it does', g.resetBreaker() === true); g.run_(2); ok('and the power is back', near(g.out.v, 230, 12), say(g)); }
    { const q = make(); q.start(); q.run_(2); let pk = 0; load(q, { m: true }); for (let i = 0; i < 360; i++) { q.step(1 / 120); pk = Math.max(pk, q.out.i); } ok('grinder gulps current to start, then settles', pk > 3 * q.out.i && q.motor.w * 9.55 > 2700, `${pk.toFixed(1)} A then ${q.out.i.toFixed(1)} A`); }
    { const q = make(); q.start(); q.run_(2); q.short.on = true; q.run_(0.4); ok('short circuit: breaker snaps open at once', !q.B.on && q.B.why === 'magnetic', q.log.at(-1)); q.resetBreaker(); q.run_(0.4); ok('and again if it is reset onto the fault', !q.B.on); }
    { const a = make(), b = make(); for (const q of [a, b]) { q.start(); load(q, { lamps: all }); } a.run_(2); for (let i = 0; i < 2 * 120 * 20; i++) b.step(0.05 / 120); ok('slow motion gives the same generator', near(a.out.v, b.out.v, 6) && near(a.sim.rpm, b.sim.rpm, 40), `${say(a)} and ${say(b)}`); }
  },
  fault() {
    const f = (n, set, test, t = 4) => { const g = make(); g.start(); load(g, { lamps: all, a: true }); g.run_(2); set(g); g.run_(t); ok(n, test(g), say(g)); return g; };
    f('no regulator: only a trace of voltage', (g) => (g.hw.avr = 0), (g) => g.out.v > 1 && g.out.v < 15); f('no brushes: the same', (g) => (g.hw.brush = 0), (g) => g.out.v < 15);
    f('worn brushes: voltage sags under load', (g) => { g.hw.w.brush = 1; }, (g) => g.out.v < 205 && g.out.v > 40);
    f('no stator: nothing at all', (g) => (g.hw.stator = 0), (g) => g.out.v < 1); f('burnt stator: weak', (g) => (g.hw.burnt = 1), (g) => g.out.v < 150);
    f('governor weights missing: overspeed', (g) => (g.hw.gov = 0), (g) => g.sim.rpm > 3800 && g.log.length); f('governor spring off: drops to idle and the voltage falls', (g) => (g.hw.arm = 0), (g) => g.sim.rpm < 2300 && g.out.v < 200);
    f('low oil: the oil switch stops it', (g) => (g.sim.oil = 0.1), (g) => g.sim.rpm < 5 && /oil/.test(g.log[0]), 6); f('breaker off the panel: no output', (g) => (g.hw.breaker = 0), (g) => g.out.v < 1 && g.sim.rpm > 2900);
    f('outlet A removed: its loads go dead', (g) => (g.hw.outA = 0), (g) => g.out.i < 0.1 && g.out.v > 210); f('no spark: stops and the lights go out', (g) => (g.sim.hw.coil = 0), (g) => g.sim.rpm < 5 && g.lamps[0].light < 0.01, 7);
    { const g = make(); g.hw.recoil = 1; g.sim.seized = 'bearings'; g.yank(); g.run_(2); ok('seized: the cord will not pull', g.log.length === 1 && g.sim.rpm === 0, g.log[0]); }
  },
  heat() {
    { const g = make(); g.start(); load(g, { lamps: all, b: true }); g.sim.heatRate = 10; g.run_(40); ok('rated load for seven minutes: everything settles warm', g.Tw < 400 && g.sim.Tw > 360 && g.sim.Tw < 460 && g.B.on, `head ${(g.sim.Tw - 273).toFixed(0)}, windings ${(g.Tw - 273).toFixed(0)} C`); }
    { const g = make(); g.start(); g.B.amps = 100; g.sim.heatRate = 10; g.short.r = 15; g.short.on = true; let t = 0; while (!g.hw.burnt && t < 90) { g.run_(1); t++; } ok('breaker bypassed on a heavy overload: the windings burn out', g.hw.burnt && g.log.some((x) => /windings/.test(x)), `${t * 10} s, ${(g.Tw - 273).toFixed(0)} C`); }
    { const g = make(); g.start(); load(g, { b: true }); g.sim.hw.fan = 0; g.sim.heatRate = 10; g.run_(35); ok('no cooling fan: overheats', g.log.some((x) => /Overheating/.test(x)), `head ${(g.sim.Tw - 273).toFixed(0)} C`); }
    { const g = make(); g.start(); load(g, { b: true }); g.hw.float = 0; g.sim.oil = 0.05; let t = 0; while (!g.sim.seized && t < 120) { g.run_(1); t++; } ok('no oil and no oil switch: seizes', g.sim.seized === 'bearings', `${t} s`); }
  },
};
for (const k in tests) if (!want || want === k) tests[k]();
void GEN; console.log(bad ? `${bad} FAILED` : 'All generator checks passed'); process.exit(bad ? 1 : 0);
