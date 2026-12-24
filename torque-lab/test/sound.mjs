// Checks the generated sound samples: pitch, clean loops, levels, and that every sound is really there.
import { BASE, engineLoops, evenFire, meshLoop, pipe, room, hissLoop, crackleLoop, rumbleLoop, ONCE } from '../src/sound/waves.js';
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); }, SR = 48000, top = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const tone = (a, f) => { let c = 0, s = 0; for (let i = 0; i < a.length; i++) { c += a[i] * Math.cos((2 * Math.PI * f * i) / SR); s += a[i] * Math.sin((2 * Math.PI * f * i) / SR); } return (2 * Math.hypot(c, s)) / a.length; };
const seam = (a) => { let m = 0; for (let i = 1; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - a[i - 1])); return Math.abs(a[0] - a.at(-1)) <= m * 1.05; }, sound = (a) => a.every(Number.isFinite) && top(a) > 0.3 && top(a) <= 1;
for (const cyl of [1, 4, 6, 8]) {
  const L = engineLoops(SR, { fires: evenFire(cyl) }), f = (BASE / 120) * cyl; ok(`${cyl} cylinder: loops are sound, centred and join up`, Object.values(L).every((a) => sound(a) && Math.abs(mean(a)) < 1e-3 && seam(a)), `${(L.exhaust.length / SR).toFixed(2)} s`);
  const main = tone(L.exhaust, f), off = Math.max(tone(L.exhaust, f * 1.5), tone(L.exhaust, f * 0.5)); ok(`${cyl} cylinder: fires ${f} times a second at ${BASE} rpm`, main > off * 3, `${main.toFixed(3)} against ${off.toFixed(3)}`);
}
{ const a = meshLoop(SR, 38); ok('gear teeth sing at teeth x turns', tone(a, 38 * BASE / 60) > 0.2 && seam(a)); }
{ const a = pipe(SR, { length: 1.05 }), b = pipe(SR, { length: 0.26 }), best = (x) => { let m = 0, k = 0; for (let f = 40; f < 900; f += 4) { const t = tone(x, f); if (t > m) { m = t; k = f; } } return k; }; ok('a short exhaust rings higher than a long one', best(pipe(SR, { length: 0.26, box: [] })) > best(pipe(SR, { length: 1.05, box: [] })) * 2 && a.every(Number.isFinite) && b.every(Number.isFinite)); ok('the workshop echo dies away', Math.abs(room(SR, 3).at(-1)) < 1e-3); }
for (const [n, f] of [['hiss', hissLoop], ['crackle', crackleLoop], ['rumble', rumbleLoop]]) ok(`${n} loop`, sound(f(SR)));
for (const sr of [44100, 48000]) { const wrong = Object.entries(ONCE).filter(([, f]) => { const a = f(sr); return !sound(a) || Math.abs(a.at(-1)) > 0.02; }).map(([k]) => k); ok(`all ${Object.keys(ONCE).length} single sounds at ${sr} Hz`, !wrong.length, wrong.join()); }
console.log(bad ? `${bad} FAILED` : 'All sound checks passed'); process.exit(bad ? 1 : 0);
