// The generator's Run and Readings tabs.
import { el } from './deck.js';

const C = (k) => Math.round(k - 273);
export function genRun(d) {
  const e = d.e, g = e.gen, s = e.sim, live = () => s.turning, wake = () => { e.board.wake(); d.ui.refresh(); }, tog = (label, get, set) => d.control({ type: 'toggle', label, get, set: (v) => { set(v); wake(); } });
  const step = (n) => d.button(`${n > 0 ? '+' : '−'}${Math.abs(n)}°`, () => e.turnBy(n));
  const start = d.button('Pull the cord', () => e.pull(), 'start'); d.live.push(() => { start.disabled = !!g.pull || (s.out.fired && s.rpm > 900); });
  const chip = (label, get, set) => { const b = el('button', { type: 'button', textContent: label, className: 'chip' }); b.onclick = () => { set(!get()); wake(); d.app.touched(); d.refresh(true); }; d.live.push(() => b.setAttribute('aria-pressed', String(!!get()))); return b; };
  const reset = d.button('Reset the breaker', () => e.resetBreaker()); d.live.push(() => { reset.hidden = g.B.on; });
  const o = () => g.out;
  return [
    el('div', { className: 'gauges' }, d.dial(4000, 3600), el('dl', { className: 'facts' },
      d.row('Voltage', () => `${Math.round(o().v)} V`, () => (live() && s.rpm > 900 ? (o().v < 200 ? ['bad', g.B.on ? 'Low' : 'Breaker off'] : o().v > 250 ? ['bad', 'High'] : null) : null)),
      d.row('Frequency', () => `${o().hz.toFixed(1)} Hz`, () => (live() && s.rpm > 900 && (o().hz < 48 || o().hz > 54) ? ['warn', o().hz < 48 ? 'Slow' : 'Fast'] : null)),
      d.row('Current', () => `${o().i < 0.05 ? '0.0' : o().i.toFixed(1)} A`, () => (o().i > 10.3 ? ['bad', 'Overload'] : null)), d.row('Power out', () => `${Math.round(Math.max(0, o().w))} W`))),
    el('div', { className: 'pairline' }, tog('Engine switch', () => g.sw, (v) => { if (v && !g.hw.sw) return e.say('The engine switch is off the machine.'); g.sw = v; }), start),
    el('div', { className: 'pairline' }, tog('Choke', () => g.choke, (v) => { g.choke = v; e.dirtyPose = true; }), tog('Fuel tap', () => g.tap, (v) => { g.tap = v; e.dirtyPose = true; })),
    d.head('What it is powering'),
    el('div', { className: 'chips' }, ...g.lamps.map((l, i) => chip(`Lamp ${i + 1}`, () => l.on, (v) => { l.on = v; })), chip('1 kW heater', () => g.heaters[0].on, (v) => { g.heaters[0].on = v; }), chip('1.5 kW heater', () => g.heaters[1].on, (v) => { g.heaters[1].on = v; }), chip('Grinder', () => g.run, (v) => { g.run = v; }), chip('Short circuit', () => g.short.on, (v) => { g.short.on = v; })), reset,
    d.control({ type: 'slider', label: 'Governor set to', unit: 'rpm', min: 1300, max: 3600, step: 50, get: () => g.set, set: (v) => { g.set = v; } }),
    d.speed(),
    el('div', { className: 'steps' }, step(-10), step(-1), d.button(() => (e.paused ? 'Resume' : 'Pause'), () => { e.paused = !e.paused; }, 'mid'), step(1), step(10)),
  ];
}
export function genRead(d) {
  const e = d.e, g = e.gen, s = e.sim, o = s.out, live = () => s.turning && o.rpm > 0, or = (f) => () => (live() ? f() : 'None'), nice = (list) => (pts) => { const m = Math.max(0, ...pts.map((p) => Math.abs(p[1]))); return list.find((v) => v >= m * 1.03) || list.at(-1) * 2; };
  let T = { v: [], i: [] }, n = -1; const trace = (k) => { if (g.wave.n !== n) { n = g.wave.n; T = g.trace(101); } return T[k]; }, xt = [[0, '0'], [10, '10'], [20, '20'], [30, '30'], [40, '40']];
  return [
    d.chart({ title: 'Voltage at the outlets, V', name: 'Voltage over time', xs: [0, 40], xt, xl: 'Time, thousandths of a second', both: true, ymax: nice([10, 50, 100, 200, 400]), line: () => ({ pts: trace('v') }), tip: (q) => `${q[0].toFixed(1)} ms ${Math.round(q[1])} V` }),
    d.chart({ title: 'Current, A', name: 'Current over time', xs: [0, 40], xt, xl: 'Time, thousandths of a second', both: true, ymax: nice([1, 2, 4, 10, 20, 40, 100, 200]), line: () => ({ pts: trace('i') }), tip: (q) => `${q[0].toFixed(1)} ms ${q[1].toFixed(1)} A` }),
    el('dl', { className: 'facts' },
      d.row('Frequency = speed × poles ÷ 120', () => `${Math.round(s.rpm)} × ${g.poles} ÷ 120`), d.row('Shaft power in', or(() => `${Math.round(Math.max(0, g.Tavg * s.w))} W`)), d.row('Electrical power out', or(() => `${Math.round(Math.max(0, g.mp))} W`)), d.row('Power factor', () => (g.mi.rms > 0.1 ? g.out.pf.toFixed(2) : 'No load')),
      d.row('Throttle, set by the governor', () => `${Math.round(g.gx * 100)}%`), d.row('Rotor current, set by the regulator', () => `${g.ifd.toFixed(2)} A`), d.row('Alternator windings', () => `${C(g.Tw)} °C`, () => (g.hw.burnt ? ['bad', 'Burnt out'] : g.Tw > 388 ? ['bad', 'Overheating'] : null)), d.row('Breaker heat, trips at 100%', () => `${Math.round((g.B.heat / 1.75) * 100)}%`, () => (!g.B.on ? ['bad', 'Tripped'] : g.B.heat > 1 ? ['warn', 'Will trip'] : null)),
      d.row('Battery charging', () => `${Math.max(0, g.m12).toFixed(1)} A`, () => (g.fuse.blown ? ['bad', 'Fuse blown'] : null)), d.row('Battery charge', () => `${Math.round(g.battery.soc * 100)}%`),
      d.row('Peak pressure', or(() => `${(o.peak / 1e5).toFixed(0)} bar`)), d.row('Fuel use', or(() => `${((o.fuel * 3600) / 0.745).toFixed(2)} l/h`)), d.row('Misfires', or(() => `${Math.round(s.misfires * 100)}%`), () => (live() && s.ign && s.misfires > 0.08 ? ['warn', 'Missing'] : null)),
      d.row('Cylinder head', () => `${C(s.Tw)} °C`, () => (s.Tw > S_HOT ? ['bad', 'Overheating'] : null)), d.row('Oil temperature', () => `${C(s.To)} °C`), d.row('Oil film', () => `${Math.round(s.film * 100)}%`, () => (s.film < 0.5 ? ['bad', 'Metal touching'] : null)), d.row('Exhaust', () => `${C(s.Tx)} °C`)),
    d.control({ type: 'toggle', label: 'Heat and wear 10 times faster', get: () => s.heatRate === 10, set: (v) => { s.heatRate = v ? 10 : 1; } }),
  ];
}
const S_HOT = 490;
