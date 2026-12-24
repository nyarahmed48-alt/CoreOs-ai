// Lays out the circuit diagram: symbols stand where the parts stand on the board, and every real wire is routed
// round them on a grid, so the drawing always shows exactly the wires that are there.
import { COMPS, TERMS } from './harness.js';
const P = 0.0145, W = 118, H = 78; // grid pitch in metres, and size
export const cell = (x, y) => [Math.round(x / P + W / 2), Math.round(H / 2 - y / P)];
const at = (x, y) => y * W + x, DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];

export function route(wires) {
  const block = new Uint8Array(W * H), used = [new Uint8Array(W * H), new Uint8Array(W * H)], shown = new Set(wires.flatMap((w) => [TERMS[w.from].c, TERMS[w.to].c])), out = [], pins = new Uint8Array(W * H), label = new Uint8Array(W * H);
  for (const k of shown) { const d = COMPS[k], b = d.bus ? [0.36, 0] : k === 'K1' ? [0.085, 0.04] : k === 'BAT' ? [0.06, 0.12] : [Math.min(0.04, Math.max(0.02, d.box[0])), Math.abs(d.pins[0][3])], [x0, y0] = cell(d.at[0] - b[0], d.at[1] + b[1]), [x1, y1] = cell(d.at[0] + b[0], d.at[1] - b[1]); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x >= 0 && y >= 0 && x < W && y < H) block[at(x, y)] = 1; const n = d.bus || k === 'K1' || k === 'BAT' ? 0 : 11, [lx, ly] = cell(...d.at); for (let y = ly - 2; y <= ly + 3; y++) for (let x = lx; x < lx + n; x++) if (x < W && y < H) label[at(x, y)] = 1; }
  for (const t of Object.values(TERMS)) if (shown.has(t.c)) { const [x, y] = cell(t.x, t.y); pins[at(x, y)] = 1; }
  // Short ones first: they have the least room to go round
  for (const w of [...wires].sort((a, b) => span(a) - span(b))) { const p = path(w); out.push({ w, p }); for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i], v = ax === bx ? 1 : 0, n = Math.abs(bx - ax) + Math.abs(by - ay); for (let k = 0; k <= n; k++) used[v][at(ax + Math.sign(bx - ax) * k, ay + Math.sign(by - ay) * k)]++; } }
  return { shown, routes: out };
  function span(w) { const a = TERMS[w.from], b = TERMS[w.to]; return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
  function path(w) {
    const A = TERMS[w.from], B = TERMS[w.to], [sx, sy] = cell(A.x, A.y), [gx, gy] = cell(B.x, B.y), cost = new Float32Array(W * H * 4).fill(1e9), from = new Int32Array(W * H * 4).fill(-1), heap = [], S = at(sx, sy), G = at(gx, gy), sd = A.dir > 0 ? 3 : 1, gd = B.dir > 0 ? 1 : 3;
    const push = (f, s) => { let i = heap.push([f, s]) - 1; while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } }, pop = () => { const t = heap[0], e = heap.pop(); if (heap.length) { heap[0] = e; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return t; };
    cost[S * 4 + sd] = 0; push(0, S * 4 + sd); let end = -1;
    while (heap.length) {
      const [, s] = pop(), c = s >> 2, d = s & 3, x = c % W, y = (c / W) | 0, g = cost[s]; if (c === G) { end = s; break; }
      for (let k = 0; k < 4; k++) {
        if ((k + 2) % 4 === d) continue; const X = x + DX[k], Y = y + DY[k]; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const C = at(X, Y); if (C !== G && (pins[C] || block[C]) && !(c === S && k === sd)) continue; if (C === G && COMPS[B.c].bus !== true && k !== gd) { if (block[c]) continue; }
        const v = k % 2, along = used[v][C] + used[v][c], n = g + 1 + (k !== d ? 4 : 0) + along * 14 + (used[1 - v][C] ? 2.5 : 0) + (near(X, Y, v) ? 0.7 : 0) + (label[C] ? 2.5 : 0) + (C === G && k !== gd ? 6 : 0), t = C * 4 + k;
        if (n < cost[t]) { cost[t] = n; from[t] = s; push(n + Math.abs(X - gx) + Math.abs(Y - gy), t); }
      }
    }
    if (end < 0) return [[sx, sy], [gx, sy], [gx, gy]]; const pts = []; for (let s = end; s >= 0; s = from[s]) { const c = s >> 2; pts.push([c % W, (c / W) | 0]); } pts.reverse();
    return pts.filter((p, i) => !i || i === pts.length - 1 || (pts[i - 1][0] - p[0]) * (p[1] - pts[i + 1][1]) !== (pts[i - 1][1] - p[1]) * (p[0] - pts[i + 1][0]));
  }
  function near(x, y, v) { return v ? used[1][at(Math.max(0, x - 1), y)] || used[1][at(Math.min(W - 1, x + 1), y)] : used[0][at(x, Math.max(0, y - 1))] || used[0][at(x, Math.min(H - 1, y + 1))]; }
}
