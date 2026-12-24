// Turns the engine builder's choices into the numbers the engine simulation needs. Nothing about an engine's power is
// looked up: it follows from the bore, stroke, valves, compression, fuel and boost worked out here. No three.js.
import { car, big } from '../engine/multi.js';
import { SPEC, geometry } from '../engine/physics.js';
const { PI, max, min, round, sqrt } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), RAD = PI / 180;

export const FUELS = {
  petrol: { name: 'Petrol', st: 14.7, lhv: 43.4e6, rho: 0.745, octane: [78, 100] },
  ethanol: { name: 'Ethanol', st: 9.0, lhv: 26.8e6, rho: 0.789, octane: [92, 110] },
  gas: { name: 'LPG', st: 15.6, lhv: 46.1e6, rho: 0.54, octane: [90, 106] },
  diesel: { name: 'Diesel', st: 14.5, lhv: 42.5e6, rho: 0.84 },
};
export const LAYOUTS = { inline: { name: 'In line', n: [1, 2, 3, 4, 5, 6, 8] }, v: { name: 'V', n: [2, 4, 6, 8, 10, 12] }, flat: { name: 'Flat', n: [2, 4, 6, 8, 10, 12] } };
export const PRESETS = {
  i4: { name: '2.0 inline-4', layout: 'inline', n: 4, bore: 84, stroke: 90, ratio: 10.4, fuel: 'petrol', boost: 0 },
  t4: { name: '2.0 turbo four', layout: 'inline', n: 4, bore: 84, stroke: 90, ratio: 9.2, fuel: 'petrol', boost: 1.0 },
  v6: { name: '3.0 V6', layout: 'v', angle: 60, n: 6, bore: 84, stroke: 90, ratio: 10.4, fuel: 'petrol', boost: 0 },
  v8: { name: '5.0 V8', layout: 'v', angle: 90, n: 8, bore: 94, stroke: 90, ratio: 10.5, fuel: 'petrol', boost: 0 },
  f6: { name: '3.6 flat-six', layout: 'flat', n: 6, bore: 98, stroke: 80, ratio: 11, fuel: 'petrol', boost: 0 },
  v12: { name: '6.0 V12', layout: 'v', angle: 60, n: 12, bore: 86, stroke: 86, ratio: 11, fuel: 'petrol', boost: 0 },
  d4: { name: '3.4 turbo diesel', layout: 'inline', n: 4, bore: 100, stroke: 108, ratio: 17, fuel: 'diesel', boost: 1.0 },
  one: { name: '400 cc single', layout: 'inline', n: 1, bore: 80, stroke: 80, ratio: 9.5, fuel: 'petrol', boost: 0 },
};
export const LIMITS = { bore: [60, 120], stroke: [50, 130], ratio: [6, 22], boost: [0, 2], angle: [45, 120] };
const near = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
// Any set of choices made safe: used by the builder, by saves and by imported text
export function tidy(o = {}) {
  o = o && typeof o === 'object' ? o : {}; const f = (v, [a, b], d) => (typeof v === 'number' && isFinite(v) ? clamp(v, a, b) : d), layout = Object.hasOwn(LAYOUTS, o.layout) ? o.layout : 'inline', fuel = Object.hasOwn(FUELS, o.fuel) ? o.fuel : 'petrol';
  return { layout, n: near(LAYOUTS[layout].n, f(o.n, [1, 12], 4)), angle: layout === 'v' ? round(f(o.angle, LIMITS.angle, 90)) : layout === 'flat' ? 180 : 0, bore: round(f(o.bore, LIMITS.bore, 84)), stroke: round(f(o.stroke, LIMITS.stroke, 90)), ratio: round(f(o.ratio, LIMITS.ratio, 10.4) * 10) / 10, fuel, boost: round(f(o.boost, LIMITS.boost, 0) * 10) / 10 };
}
// Crank throws of one row, as firing places: which goes first, second and so on
const ROW = { 1: [0], 2: [0, 1], 3: [0, 2, 1], 4: [0, 3, 1, 2], 5: [0, 4, 1, 3, 2].map((_, i) => [0, 1, 4, 2, 3][i]), 6: [0, 4, 2, 5, 1, 3], 8: [0, 5, 2, 7, 6, 3, 4, 1].map((_, i) => [0, 7, 5, 2, 6, 3, 4, 1][i]) };
// Evenly spaced firing for any layout. In a V the second bank follows by whichever even gap needs the least split of the shared crankpin.
export function firing(q) {
  const { n, layout } = q; if (layout === 'inline') return { off: ROW[n].map((k) => (k * 720) / n), bank: Array(n).fill(0), lean: [0] };
  const m = n / 2, gap = 720 / n, half = q.angle / 2, off = [], bank = []; let d = 360;
  const A = layout === 'flat' ? ROW[m].map((k) => k * gap) : ROW[m].map((k) => k * gap * 2);
  if (layout === 'v') { const want = q.angle, away = (x) => { const e = Math.abs((((x - want) % 360) + 540) % 360 - 180); return e; }; d = gap; for (let k = 1; k < n; k += 2) if (away(k * gap) < away(d) - 1e-6) d = k * gap; }
  for (let i = 0; i < m; i++) { off.push(A[i], (A[i] + d) % 720); bank.push(0, 1); } return { off, bank, lean: [-half, half] };
}
export const litres = (q) => (PI / 4) * (q.bore / 100) ** 2 * (q.stroke / 100) * q.n;
export const nameOf = (q) => `${litres(q).toFixed(1)} ${q.boost ? 'turbo ' : ''}${q.fuel === 'diesel' ? 'diesel ' : ''}${q.layout === 'inline' ? (q.n === 1 ? 'single' : `inline-${q.n}`) : q.layout === 'v' ? `V${q.n}` : `flat-${q.n}`}`;

export function engineSpec(o) {
  const q = tidy(o), F = FUELS[q.fuel], D = q.fuel === 'diesel', kb = q.bore / 84, ks = q.stroke / 90, ka = kb * kb, kv = ka * ks, { off, bank, lean } = firing(q), n = q.n, size = kv * n;
  // Safe top speed comes from how fast the pistons can move: about 19 m/s in petrol engines, 13 in diesels
  const limit = round(clamp(((D ? 13 : 19.5) * 30) / (q.stroke / 1000), 2500, 9000) / 50) * 50, S = big(car({ key: 'x', name: nameOf(q), off, bank, lean }), kb), lift = S.valve.lift, m0 = (size * SPEC.bore ** 2 * (PI / 4) * SPEC.stroke * limit) / 120 * 1.2 * 0.9 * (1 + q.boost);
  Object.assign(S, {
    stroke: q.stroke / 1000, rod: 0.150 * (0.35 * kb + 0.65 * ks), n, build: q, ratio: q.ratio, area: ka, size: n * 0.8 * (D ? 1.35 : 1) * kv, st: F.st, lhv: F.lhv, rho: F.rho, knock: !D,
    ports: { I: 6.6e-4 * ka * (D ? 0.95 : 1), E: 4.9e-4 * ka * (D ? 0.95 : 1) }, throat: 5.6e-4 * n * ka * (1 + 0.35 * (q.boost > 0)), plenum: 8e-4 * n * kv, runA: 9.5e-4 * ka, runV: 2.6e-4 * kv, runL: 0.36 * clamp(6500 / limit, 0.6, 1.4), recip: 0.62 * (0.4 + 0.6 * kv) * ka ** 0.5 * (D ? 1.35 : 1),
    inertia: 0.012 * n * kv * ks, flywheel: max(0.05, (D ? 0.4 : 0.125) * (0.5 + 0.12 * size)) * (n < 3 ? 1.6 : 1), crankT: (150 + 22 * n) * max(0.55, kv) * (D ? 1.9 : 1) * sqrt(q.ratio / 10), tank: max(3, round(size * 2)), oil: max(0.8, round(size * 11) / 10), coolant: max(1, round(size * 15) / 10),
    idleK: (0.27 * n + 0.2) * kv, idleA: 1.6e-5 * (0.27 * n + 0.2) * kv, pull: 3e-7 * (limit > 6500 ? (6500 / limit) ** 2 : 1), backK: 0.02 * clamp((6500 / limit) ** 2, 0.4, 2),
    drag: { ring: 110 * kb * (D ? 1.25 : 1), pin: 0.026 * kb, oil: 0.13 * (n + 1) * ka * ks, train: 0.3 * n * kb, chain: 0.35 * lean.length * kb }, idle: D ? 800 : n < 3 ? 1100 : 850, limit, brakeMax: 0,
  });
  const M = 40 + 18 * size; S.mount = { m: M, k: M * 2800, c: M * 12, J: 1 + 0.35 * size, kr: 1500 + 500 * size, cr: 9 + 3 * size };
  // Room between valve and piston at top dead centre: enough for the lobe this stroke needs, plus a millimetre
  const G = geometry(S); let need = 0; for (let d = -120; d <= 120; d += 2) for (const [c, s] of [[S.cam.I, -1], [S.cam.E, 1]]) { void s; const ph = 360 + d; need = max(need, G.liftAt(ph, c) * S.meet - G.drop(d * RAD)); } S.gap = max(S.gap, need + 0.001); void lift;
  if (q.boost) { const x = m0 * 33; S.turbo = { choke: (0.8 + 0.6 * q.boost) / (x * x), lift: 6.5e-9, gate: q.boost * 1e5 * 0.94, drag: 4.2e-12 * max(0.3, m0 / 0.12), J: 4.5e-5 * max(0.12, m0 / 0.12) ** 1.3 }; }
  if (D) Object.assign(S, { diesel: true, inject: 11, spray: 22, shot: (G.VD * 1.13 * (1 + 0.8 * q.boost)) / (14.5 * 1.38), governed: true, mix: 1 });
  return S;
}
// Plain facts for the builder, before anything is built
export function facts(o) { const q = tidy(o), S = engineSpec(q), c = firing(q); return { litres: litres(q), limit: S.limit, piston: (2 * q.stroke / 1000 * S.limit) / 60, order: c.off.map((v, i) => [v, i + 1]).sort((a, b) => a[0] - b[0]).map((v) => v[1]), gap: 720 / q.n, name: nameOf(q) }; }
// Where everything on a built engine sits, in metres, crankshaft along z with the flywheel at -z. Shared by the drawing and the floor plan.
export const AXIS = 0.62;                                                        // height of every shaft above the floor, so machines line up
export function dims(o) {
  const q = tidy(o), S = engineSpec(q), D = q.fuel === 'diesel', b = S.bore, r = S.stroke / 2, l = S.rod, two = q.layout !== 'inline', m = two ? q.n / 2 : q.n, stag = two ? b * 0.27 : 0, P = b * (two ? 1.30 : 1.20), half = (m * P + stag) / 2 + 0.012, crown = b * (D ? 0.46 : 0.38), deck = r + l + crown + 0.0015;
  const hh = b * 0.62 + 0.012, cover = b * 0.52 + 0.012, top = deck + hh + cover, cw = Math.min(r + b * 0.42, l - r - b * 0.10), cc = Math.max(cw + 0.012, r + b * 0.38), fly = clamp(0.085 + b * 0.55 + r * 0.4, 0.10, 0.19), lean = (q.angle / 2) * RAD, zf = half + 0.062, zr = half + 0.052;
  const wide = two ? Math.max(Math.sin(lean) * top + Math.cos(lean) * b * 0.9, cc + 0.10) : b * 0.9 + 0.24, tall = two ? Math.cos(lean) * top + Math.sin(lean) * b * 0.8 + (q.layout === 'flat' ? 0.24 : 0.12) : top + 0.05;
  return { q, S, b, r, l, m, two, stag, P, half, crown, deck, hh, cover, top, cw, cc, fly, lean, zf, zr, wide, tall, port: -(zr + 0.030), w: 2 * wide + 0.06, h: AXIS + tall, front: zf + 0.24, D };
}
