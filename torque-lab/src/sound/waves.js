// Every sound in the game starts here, as samples worked out in code. No audio API, so it can be tested on its own.
// Engine loops hold a run of whole four-stroke cycles recorded at one speed; playing them faster or slower gives
// any other speed. Pipes, silencers and metal keep their own pitch whatever the speed, so they are separate filters.
const { PI, sin, exp, max, min, abs, round, floor, pow, tanh } = Math, TAU = 2 * PI;
export const BASE = 1500; // rpm at which engine loops play back unaltered
export function noise(seed = 1) { let s = (seed * 48271) % 2147483647 || 1; return () => ((s = (s * 16807) % 2147483647) / 1073741823.5) - 1; }
const lowpass = (a, k) => { let y = 0; for (let i = 0; i < a.length; i++) a[i] = y += (a[i] - y) * k; return a; };
// Settles the filter first, so a loop has no click where its end meets its start
const lowpassLoop = (a, k) => { let y = 0; for (let n = 0; n < 2; n++) for (let i = 0; i < a.length; i++) { y += (a[i] - y) * k; if (n) a[i] = y; } return a; };
export function peak(a, to = 1) { let m = 0, dc = 0; for (const v of a) dc += v; dc /= a.length; for (let i = 0; i < a.length; i++) { a[i] -= dc; m = max(m, abs(a[i])); } if (m) for (let i = 0; i < a.length; i++) a[i] *= to / m; return a; }

// Firing angles in a 720 degree cycle. A V8 here means an even-firing one.
export const evenFire = (cyl) => Array.from({ length: cyl }, (_, i) => (i * 720) / cyl);
const EVO = 130, IVO = 350;
// spec: { fires: [deg], seed }. Returns loops of whole cycles.
export function engineLoops(sr, spec) {
  const fires = spec.fires, N = max(4, round(16 / fires.length)), per = round((sr * 120) / BASE), n = N * per, rnd = noise(spec.seed || 5), deg = 720 / per;
  const make = () => new Float32Array(n), out = { exhaust: make(), intake: make(), ticks: make(), knock: make() };
  const hiss = lowpassLoop(make().map(() => rnd()), 0.42), soft = lowpassLoop(make().map(() => rnd()), 0.16);
  const add = (a, at, len, f) => { const i0 = floor(at / deg), m = floor(len / deg); for (let i = 0; i < m; i++) { const k = (((i0 + i) % n) + n) % n; a[k] += f(i * deg, k); } };
  for (let c = 0; c < N; c++) for (const [i, f] of fires.entries()) {
    const t = c * 720 + f, g = (1 + rnd() * 0.10) * (spec.gains?.[i] ?? 1), w = rnd() * 2.0;
    // Valve opens: the leftover pressure bursts out, then the piston pushes the rest, then the pipe pulls back
    add(out.exhaust, t + EVO + w, 330, (d, k) => { const blow = (1 - exp(-d / 3.5)) * exp(-d / 26), push = d < 230 ? sin((d / 230) * PI) : 0, pull = d > 60 ? exp(-(d - 60) / 60) * (1 - exp(-(d - 60) / 20)) : 0; return g * (blow * (1 + 0.55 * hiss[k]) + 0.16 * push * (1 + 0.8 * hiss[k]) - 0.30 * pull); });
    add(out.intake, t + IVO, 230, (d, k) => { const e = sin((d / 230) * PI); return g * e * (0.45 * sin((d / 230) * TAU) + 0.9 * soft[k] * 2); });
    // Two valves and two rockers a cylinder, closing on their seats, and the injector or points
    for (const [a, v] of [[372, 0.8], [588, 1], [EVO, 0.35], [IVO, 0.35], [700, 0.25]]) add(out.ticks, t + a + rnd() * 1.2, 5, (d) => v * (1 + rnd() * 0.12) * exp(-d / 0.9));
    add(out.knock, t + 8 + rnd() * 2, 40, (d, k) => g * exp(-d / 5) * (1 + 0.6 * hiss[k]));
    add(out.knock, t + 360 + rnd() * 3, 40, (d, k) => 0.45 * exp(-d / 5) * (1 + 0.6 * hiss[k]));
  }
  for (const k in out) peak(out[k], 0.9);
  return out;
}
// Teeth meshing: one turn of a gear, a little uneven like any real one. Played at BASE it is `teeth` x 25 Hz.
export function meshLoop(sr, teeth, seed = 3) {
  const n = round((sr * 60) / BASE) * 2, a = new Float32Array(n), r = noise(seed), amp = Array.from({ length: teeth * 2 }, () => 1 + r() * 0.22);
  for (let i = 0; i < n; i++) { const x = (i / n) * teeth * 2, k = floor(x), f = x - k; a[i] = amp[k] * (sin(f * TAU) + 0.45 * sin(2 * f * TAU) + 0.2 * sin(3 * f * TAU)); } return peak(a, 0.9);
}
// What a pipe and silencer do to a click: echoes up and down the pipe, then the boxes ring.
export function pipe(sr, { length = 0.9, loss = 0.62, dull = 0.25, box = [[170, 0.03, 0.5]], open = 0.25, tail = 0.16 }) {
  const n = round(sr * tail), d = max(2, round((2 * length * sr) / 480)), a = new Float32Array(n), line = new Float32Array(d); let y = 0; // gas in the pipe is hot: sound runs at about 480 m/s
  for (let i = 0; i < n; i++) { const back = line[i % d]; y += (back - y) * dull; const x = (i === 0 ? 1 : 0) - loss * y; line[i % d] = x; a[i] = x * open; }
  lowpass(a, 0.55); for (const [f, t, g] of box) for (let i = 0; i < n; i++) a[i] += g * 0.05 * exp(-i / sr / t) * sin((TAU * f * i) / sr);
  for (let i = 0; i < n; i++) a[i] *= min(1, (n - i) / (n * 0.3)); let e = 0; for (const v of a) e += v * v; e = 1 / Math.sqrt(e); for (let i = 0; i < n; i++) a[i] *= e; return a;
}
// The workshop itself: block walls and a concrete floor.
export function room(sr, seed) { const n = round(sr * 0.8), r = noise(seed), a = new Float32Array(n); let y = 0; for (let i = 0; i < n; i++) { const t = i / sr; y += (r() - y) * (0.75 * exp(-t * 3.2) + 0.06); a[i] = t < 0.008 ? 0 : y * exp(-t / 0.13); } let e = 0; for (const v of a) e += v * v; e = 1 / Math.sqrt(e); for (let i = 0; i < n; i++) a[i] *= e; return a; }
export function hissLoop(sr) { const n = sr * 2, r = noise(11), a = new Float32Array(n).map(() => r()); return peak(a, 0.9); }
export function crackleLoop(sr) { const n = round(sr * 1.3), r = noise(17), a = new Float32Array(n); let e = 0; for (let i = 0; i < n; i++) { if (r() > 0.9955) e = 0.4 + abs(r()) * 0.6; a[i] = r() * e + 0.35 * e * (sin((TAU * 100 * i) / sr) > 0 ? 1 : -1) * 0.4; e *= 0.996; } return peak(a, 0.9); }
export function rumbleLoop(sr) { const n = sr * 2, r = noise(23), a = lowpassLoop(new Float32Array(n).map(() => r()), 0.035); for (let k = 0; k < 14; k++) { const at = floor((k + r() * 0.15) * (n / 14)); for (let i = 0; i < sr * 0.03; i++) a[(((at + i) % n) + n) % n] += 0.12 * exp(-i / (sr * 0.006)) * r(); } return peak(a, 0.9); }

// --- single sounds: struck metal rings in a few modes, and contact makes a short burst of noise --------------------
function hit(sr, len, modes, bursts = [], seed = 7) {
  const n = round(sr * len), a = new Float32Array(n), r = noise(seed);
  for (const [f, t, g, at = 0] of modes) { const i0 = round(at * sr), ph = 0; for (let i = i0; i < n; i++) { const q = (i - i0) / sr; a[i] += g * (1 - exp(-q * 5000)) * exp(-q / t) * sin(TAU * f * q + ph); } }
  for (const [t, g, k, at = 0, rise = 0.0005] of bursts) { const i0 = round(at * sr); let y = 0; for (let i = i0; i < n; i++) { const q = (i - i0) / sr; y += (r() - y) * k; a[i] += g * (1 - exp(-q / rise)) * exp(-q / t) * y; } }
  const fade = round(sr * 0.004); for (let i = 0; i < fade; i++) a[n - 1 - i] *= i / fade; return peak(a, 0.9);
}
export const ONCE = {
  tap: (s) => hit(s, 0.05, [[1900, 0.005, 0.5], [900, 0.006, 0.5]], [[0.002, 0.5, 0.5]]),
  switch: (s) => hit(s, 0.09, [[2600, 0.006, 0.4], [1250, 0.009, 0.6], [2100, 0.007, 0.5, 0.017], [820, 0.012, 0.6, 0.017]], [[0.002, 0.9, 0.7], [0.003, 0.9, 0.6, 0.017]]),
  ratchet: (s) => hit(s, 0.035, [[3900, 0.004, 0.6], [2500, 0.006, 0.6], [5600, 0.003, 0.3]], [[0.0012, 0.8, 0.8]]),
  driver: (s) => hit(s, 0.06, [[620, 0.010, 0.3]], [[0.018, 0.8, 0.22, 0, 0.006]]),
  torque: (s) => hit(s, 0.14, [[1750, 0.014, 0.8], [3100, 0.009, 0.5], [520, 0.022, 0.6], [1500, 0.010, 0.4, 0.028]], [[0.002, 1, 0.8], [0.002, 0.6, 0.8, 0.028]]),
  creak: (s) => hit(s, 0.10, [[430, 0.02, 0.5], [710, 0.018, 0.4], [455, 0.02, 0.4, 0.022], [735, 0.018, 0.3, 0.041]], [[0.02, 0.35, 0.3, 0, 0.004]]),
  snap: (s) => hit(s, 0.45, [[1420, 0.07, 0.6], [2730, 0.05, 0.5], [4300, 0.03, 0.3], [260, 0.03, 0.9]], [[0.006, 1.6, 0.9]]),
  lift: (s) => hit(s, 0.22, [[980, 0.03, 0.12, 0.05], [1630, 0.03, 0.10, 0.09]], [[0.06, 0.8, 0.16, 0, 0.03]]),
  thud: (s) => hit(s, 0.40, [[128, 0.05, 1.0], [310, 0.035, 0.6], [905, 0.055, 0.30], [1480, 0.045, 0.22], [2240, 0.03, 0.12]], [[0.005, 0.9, 0.35], [0.004, 0.35, 0.35, 0.055]]),
  seat: (s) => hit(s, 0.30, [[210, 0.03, 0.8], [640, 0.03, 0.6], [1370, 0.035, 0.45], [2550, 0.02, 0.3]], [[0.003, 1.2, 0.6]]),
  boltdrop: (s) => hit(s, 0.34, [[3150, 0.05, 0.5], [4800, 0.035, 0.35], [3150, 0.03, 0.25, 0.085], [4800, 0.02, 0.2, 0.085], [3150, 0.02, 0.12, 0.135]], [[0.001, 0.8, 0.9], [0.001, 0.4, 0.9, 0.085]]),
  plug: (s) => hit(s, 0.09, [[1500, 0.008, 0.5], [740, 0.012, 0.6]], [[0.003, 0.9, 0.5], [0.012, 0.25, 0.3, 0, 0.004]]),
  unplug: (s) => hit(s, 0.08, [[1900, 0.006, 0.5], [980, 0.008, 0.4]], [[0.008, 0.5, 0.4, 0, 0.003]]),
  relay: (s) => hit(s, 0.07, [[2300, 0.007, 0.6], [1150, 0.010, 0.6], [2600, 0.004, 0.3, 0.009]], [[0.0012, 1, 0.8]]),
  breaker: (s) => hit(s, 0.22, [[930, 0.020, 0.8], [1720, 0.016, 0.6], [330, 0.030, 0.8]], [[0.003, 1.6, 0.7], [0.002, 0.6, 0.7, 0.014]]),
  pop: (s) => hit(s, 0.28, [[240, 0.02, 0.6], [2900, 0.012, 0.3]], [[0.010, 1.8, 0.75], [0.07, 0.30, 0.8, 0.012, 0.01]]),
  bang: (s) => hit(s, 0.9, [[74, 0.09, 1.3], [160, 0.05, 0.8]], [[0.014, 1.8, 0.8], [0.20, 0.45, 0.5, 0.01, 0.02]]),
  tink: (s) => hit(s, 0.35, [[4350, 0.05, 0.6], [6200, 0.035, 0.4], [2890, 0.06, 0.3]], [[0.002, 0.8, 0.95]]),
  spark: (s) => hit(s, 0.03, [], [[0.0016, 1, 0.95]]),
  chuff: (s) => hit(s, 0.30, [[82, 0.045, 1.0], [150, 0.03, 0.5]], [[0.045, 0.8, 0.12, 0, 0.004]]),
  valve: (s) => hit(s, 0.05, [[2150, 0.006, 0.6], [3420, 0.005, 0.4]], [[0.001, 0.7, 0.8]]),
  engage: (s) => hit(s, 0.16, [[540, 0.022, 0.8], [1310, 0.018, 0.5]], [[0.004, 1.2, 0.5], [0.003, 0.6, 0.6, 0.03]]),
  seize: (s) => hit(s, 1.1, [[95, 0.12, 1.2], [410, 0.10, 0.6], [1130, 0.16, 0.5], [1790, 0.12, 0.35], [2870, 0.09, 0.25]], [[0.02, 1.6, 0.6], [0.25, 0.7, 0.3, 0.02, 0.02]]),
  gate: (s) => hit(s, 0.7, [[62, 0.12, 1.2], [143, 0.09, 0.7], [388, 0.10, 0.25], [760, 0.09, 0.15]], [[0.02, 0.8, 0.2], [0.03, 0.4, 0.3, 0.09]]),
  slide: (s) => hit(s, 0.16, [[330, 0.025, 0.6], [820, 0.03, 0.3]], [[0.006, 0.9, 0.35]]),
};
export const names = Object.keys(ONCE);
export { tanh, pow };
