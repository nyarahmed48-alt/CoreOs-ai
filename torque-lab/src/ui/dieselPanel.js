// The diesel generator's Run and Readings tabs: the control panel, the transfer switch and what the workshop draws.
import { el } from './deck.js';
import { hint } from './wirePanel.js';
import { ALARMS, BANK, DRATED } from '../generator/dieselGen.js';

const C = (k) => Math.round(k - 273), LPH = 3600 / 0.84;
// What to do next, read from the state of the machine
function next(e) {
  const g = e.gen, s = e.sim; if (e.paused) return 'Paused. Press Resume to carry on.'; if (s.seized) return 'The engine has seized. Replace the damaged parts before it can turn again.';
  if (g.alarm === 'breaker') return g.bank > DRATED.kw ? 'The breaker tripped. Bring the load down, wait for it to cool, then reset it.' : 'The breaker tripped. Let it cool, then reset it.'; if (g.alarm) return `Alarm: ${ALARMS[g.alarm]} ${g.estop ? 'Release the emergency stop, then reset the alarm.' : 'Put it right, then reset the alarm.'}`;
  if (!g.hw.panel) return 'The control panel is off. Nothing can start the engine without it.'; if (!g.brain) return 'The controller has no battery voltage. Fit or charge the starting battery.'; if (s.fuel < 0.05) return 'The tank is empty. Fill it in the Take apart tab.';
  if (g.state === 'crank' || g.state === 'rest') return `Starting by itself: try ${g.tries} of 3.`; if (g.state === 'cool') return 'Running without load for a moment, so the turbo cools before it stops.'; if (g.state === 'stopping') return 'Stopping.';
  if (g.running) { if (g.source === 'gen') return g.out.kw > DRATED.kw * 1.04 ? `Overloaded: ${g.out.kw.toFixed(0)} kW from a ${DRATED.kw} kW generator. The breaker is heating up.` : g.out.kw < 3 ? 'The generator is feeding the workshop. Now raise the load.' : 'On load. Watch the speed dip and recover when you change it.'; return g.mode === 'manual' ? 'Running with no load. Press Generator to move the workshop onto it.' : 'Up to speed. The switch changes over in a moment.'; }
  if (e.missing.length) return `${e.missing.length} ${e.missing.length > 1 ? 'parts are' : 'part is'} off. Refit in the Take apart tab, or start it and see what happens.`;
  if (g.mode === 'auto') return g.mains ? 'Standing by. Switch the mains off to see it take over.' : 'The mains is off. Wait three seconds.'; if (g.mode === 'manual') return 'Press Start.'; return 'Turn the selector to Automatic or Manual.';
}
export function dieselRun(d) {
  const e = d.e, g = e.gen, s = e.sim, o = () => g.out, wake = () => { g.poke(); e.dirtyPose = true; d.ui.refresh(); }, tog = (label, get, set) => d.control({ type: 'toggle', label, get, set: (v) => { set(v); wake(); } });
  const step = (n) => d.button(`${n > 0 ? '+' : '−'}${Math.abs(n)}°`, () => e.turnBy(n)), up = () => g.running;
  const start = d.button('Start', () => { e.start(); wake(); }, 'start'), stop = d.button('Stop', () => { e.tell(g.press('stop')); wake(); }), two = el('div', { className: 'two' }, start, stop); d.live.push(() => { two.hidden = g.mode !== 'manual'; start.disabled = !!g.order; stop.disabled = !g.order; });
  const src = d.pick('source', [['mains', 'Mains'], ['none', 'Neither'], ['gen', 'Generator']], () => (g.source === 'gap' ? g.next : g.source), (to) => { e.tell(g.transfer(to)); wake(); }), sbox = el('div', {}, el('p', { className: 'lab', textContent: 'Transfer switch' }), src); d.live.push(() => { sbox.hidden = g.mode === 'auto'; });
  const reset = d.button('Reset the breaker', () => { e.resetBreaker(); wake(); }), clear = d.button('Reset the alarm', () => { e.tell(g.press('reset')); wake(); }), fix = el('div', { className: 'two' }, reset, clear); d.live.push(() => { reset.hidden = !g.tripped; clear.hidden = !g.alarm || g.alarm === 'breaker'; fix.hidden = reset.hidden && clear.hidden; });
  return [
    el('div', { className: 'gauges' }, d.dial(2000, 1725), el('dl', { className: 'facts' },
      d.row('Voltage', () => `${Math.round(o().v)} V`, () => (up() && g.runT > 4 && (o().v < 207 || o().v > 253) ? ['bad', o().v < 207 ? 'Low' : 'High'] : null)),
      d.row('Frequency', () => `${o().hz.toFixed(1)} Hz`, () => (up() && g.runT > 4 && (o().hz < 47.5 || o().hz > 52) ? ['warn', o().hz < 47.5 ? 'Slow' : 'Fast'] : null)),
      d.row('Load', () => `${Math.max(0, o().kw).toFixed(1)} kW`, () => (g.source === 'gen' && o().kw > DRATED.kw * 1.04 ? ['bad', 'Overload'] : null)),
      d.row('Oil', () => `${(s.oilP / 1e5).toFixed(1)} bar`, () => (up() && s.oilP < 1e5 ? ['bad', 'Low'] : null)), d.row('Coolant', () => `${C(s.Tc)} °C`, () => (s.steam > 0 ? ['bad', 'Boiling'] : s.Tc > 373 ? ['warn', 'Hot'] : null)))),
    hint(d, () => next(e)), fix,
    d.pick('mode', [['off', 'Off'], ['manual', 'Manual'], ['auto', 'Automatic']], () => g.mode, (v) => { g.select(v); wake(); }), two,
    el('div', { className: 'pairline' }, tog('Mains supply', () => g.mains, (v) => { g.mains = v; }), tog('Emergency stop', () => g.estop, (v) => { g.estop = v; })), sbox,
    d.head('What the workshop draws'),
    d.control({ type: 'slider', label: 'Load bank', unit: 'kW', min: 0, max: BANK, step: 1, get: () => g.bank, set: (v) => { g.bank = v; g.poke(); } }),
    el('div', { className: 'pairline' }, tog('Air compressor', () => g.motor.want, (v) => { g.motor.want = v; }), tog('Workshop circuits', () => g.lights, (v) => { g.lights = v; })),
    d.button(() => 'Short-circuit the output', () => { if (!g.powered) return e.say('There is no voltage to short.'); g.shorted = true; wake(); }),
    d.control({ type: 'slider', label: 'Governor set to', unit: 'rpm', min: 1300, max: 1800, step: 10, get: () => g.set, set: (v) => { g.set = v; } }),
    tog('Ignore the safety shutdowns', () => g.bypass, (v) => { g.bypass = v; if (v) e.say('Nothing will stop the engine now if the oil runs out or it overheats.'); }),
    d.speed(),
    el('div', { className: 'steps' }, step(-10), step(-1), d.button(() => (e.paused ? 'Resume' : 'Pause'), () => { e.paused = !e.paused; }, 'mid'), step(1), step(10)),
  ];
}
export function dieselRead(d) {
  const e = d.e, g = e.gen, s = e.sim, o = s.out, live = () => s.turning && o.rpm > 0, or = (f) => () => (live() ? f() : 'None'), nice = (list) => (pts) => { const m = Math.max(0, ...pts.map((p) => Math.abs(p[1]))); return list.find((v) => v >= m * 1.03) || list.at(-1) * 2; };
  let T = { v: [[], [], []], i: [[], [], []] }, n = -1; const trace = (k) => { if (g.wave.n !== n) { n = g.wave.n; T = g.trace(101); } return T[k]; }, xt = [[0, '0'], [10, '10'], [20, '20'], [30, '30'], [40, '40']];
  const three = (title, name, k, list, unit) => d.chart({ title, name, xs: [0, 40], xt, xl: 'Time, thousandths of a second', both: true, keys: ['Phase 1', 'Phase 2', 'Phase 3'], ymax: nice(list), line: () => { const t = trace(k); return { pts: t[0], more: [t[1], t[2]] }; }, tip: (q) => { const j = Math.round(q[0] / 0.4), t = T[k]; return `${q[0].toFixed(1)} ms: ${t.map((p) => Math.round(p[j]?.[1] ?? 0)).join(', ')} ${unit}`; } });
  const heat = () => Math.max(...g.ph.map((q) => q.B.heat)), eng = d.engineRead(); // charts of the engine come from the shared panel
  return [
    three('Voltage of each phase, V', 'Voltage of the three phases over time', 'v', [10, 50, 100, 200, 400], 'V'), three('Current in each phase, A', 'Current of the three phases over time', 'i', [5, 10, 20, 50, 100, 200, 400, 1000], 'A'),
    el('dl', { className: 'facts' },
      d.row('Frequency = speed × poles ÷ 120', () => `${Math.round(s.rpm)} × 4 ÷ 120`), d.row('Shaft power in', or(() => `${Math.max(0, (g.Tavg * s.w) / 1000).toFixed(1)} kW`)), d.row('Electrical power out', () => `${Math.max(0, g.out.kw).toFixed(1)} kW`), d.row('Power factor', () => (g.kva > 0.3 ? g.out.pf.toFixed(2) : 'No load')),
      d.row('Fuel, set by the governor', () => `${Math.round(s.rack * 100)}%`), d.row('Fuel use', or(() => `${(o.fuel * LPH).toFixed(1)} l/h`)), d.row('Turbo speed', () => `${Math.round((s.Nt * 9.549) / 1000)},000 rpm`), d.row('Boost', () => `${Math.max(0, (s.boost - 101325) / 1e5).toFixed(2)} bar`),
      d.row('Alternator windings', () => `${C(g.Tw)} °C`, () => (g.hw.burnt ? ['bad', 'Burnt out'] : g.Tw > 428 ? ['bad', 'Overheating'] : null)), d.row('Breaker heat, trips at 100%', () => `${Math.round((heat() / 1.75) * 100)}%`, () => (g.tripped ? ['bad', 'Tripped'] : heat() > 1 ? ['warn', 'Will trip'] : null)),
      d.row('Battery', () => `${g.vb.toFixed(1)} V`, () => (g.hw.battery && g.vb < 10.5 ? ['warn', 'Low'] : null)), d.row('Battery current', () => `${g.ib > 0 ? '+' : ''}${Math.round(g.ib)} A`), d.row('Air receiver', () => `${g.motor.bar.toFixed(1)} bar`)),
    d.head('The engine'), ...eng,
  ];
}
