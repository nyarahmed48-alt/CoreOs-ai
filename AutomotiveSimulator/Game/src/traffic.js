// AI traffic: lane following on the road grid, turns through intersections, obeys lights and keeps gaps.
import * as THREE from 'three';
import { N, nodePos } from './city.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const right = d => [-d[1], d[0]];
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const SL = 4.6;   // the stop line sits 4.6 m before the end of the lane, so the zebra crossing stays clear

export class Traffic {
  constructor(city, makeCar, types, count, rnd) {
    this.city = city; this.R = rnd; this.cars = []; this.makeCar = makeCar; this.types = types; this.base = count;
    this.add(count);
  }
  // add n more cars (busy shifts); trimTo() takes the extras away again
  add(n) {
    const rnd = this.R, types = this.types;
    for (let k = 0; k < n; k++) {
      const v = this.makeCar(types[Math.floor(rnd() * types.length)]);
      const style = rnd() < 0.15 ? 0.8 : rnd() < 0.2 ? 1.25 : 1;   // cautious / normal / aggressive drivers
      const ai = { v, style, react: rnd() < 0.1 ? 2.6 : 0.35 + rnd() * 0.9, greenT: 0, i: 0, j: 0, d: [1, 0], off: 1.75, s: 0, len: 1, speed: 0, cruise: (10 + rnd() * 5) * style, phase: 'road', next: null, wait: 0, horn: 0, x: 0, z: 0, h: 0, spin: 0 };
      this.place(ai, true);
      this.cars.push(ai);
    }
  }
  // a single car of a given type, dropped behind another car (police chases)
  spawnBehind(type, ref, back) {
    const ai = { v: this.makeCar(type), style: 1.3, react: 0.2, greenT: 0, i: 0, j: 0, d: [1, 0], off: 1.75, s: 0, len: 1, speed: 0, cruise: 20, phase: 'road', next: null, wait: 0, horn: 0, x: 0, z: 0, h: 0, spin: 0 };
    if (!this.spawnNear(ai, ref, back, false, ref.off)) { ai.v.root.parent && ai.v.root.parent.remove(ai.v.root); return null; }
    ai.speed = ref.speed; this.cars.push(ai); return ai;
  }
  remove(ai) { const k = this.cars.indexOf(ai); if (k >= 0) this.cars.splice(k, 1); ai.v.root.parent && ai.v.root.parent.remove(ai.v.root); }
  trimTo(n) { while (this.cars.length > n) { const a = this.cars.pop(); a.v.root.parent && a.v.root.parent.remove(a.v.root); } }
  valid(i, j, d) { const a = i + d[0], b = j + d[1]; return a >= 0 && b >= 0 && a <= N && b <= N; }
  pickNext(i, j, d) {
    const opts = DIRS.filter(e => this.valid(i, j, e) && !(e[0] === -d[0] && e[1] === -d[1]));
    if (!opts.length) return [-d[0], -d[1]];
    const st = opts.find(e => same(e, d));
    if (st && this.R() < 0.5) return st;
    return opts[Math.floor(this.R() * opts.length)];
  }
  laneFor(d, d2) {
    const r = right(d);
    if (same(d2, r)) return 5.25;
    if (d2[0] === -r[0] && d2[1] === -r[1]) return 1.75;
    return this.R() < 0.5 ? 1.75 : 5.25;
  }
  place(ai, randomS) {
    do { ai.i = Math.floor(this.R() * (N + 1)); ai.j = Math.floor(this.R() * (N + 1)); ai.d = DIRS[Math.floor(this.R() * 4)]; } while (!this.valid(ai.i, ai.j, ai.d));
    this.startSeg(ai, ai.i, ai.j, ai.d, null);
    if (randomS) ai.s = this.R() * ai.len * 0.8;
    ai.speed = ai.cruise * 0.7;
  }
  startSeg(ai, i, j, d, off) {
    ai.i = i; ai.j = j; ai.d = d; ai.phase = 'road';
    const bi = i + d[0], bj = j + d[1];
    ai.next = this.pickNext(bi, bj, d);
    ai.off = off ?? this.laneFor(d, ai.next);
    const r = right(d), A = nodePos(i, j), B = nodePos(bi, bj);
    ai.S = new THREE.Vector3(A.x + d[0] * 7 + r[0] * ai.off, 0, A.z + d[1] * 7 + r[1] * ai.off);
    ai.E = new THREE.Vector3(B.x - d[0] * 8 + r[0] * ai.off, 0, B.z - d[1] * 8 + r[1] * ai.off);
    ai.len = ai.S.distanceTo(ai.E); ai.s = 0; ai.committed = false;
    ai.blink = same(ai.next, r) ? 1 : (ai.next[0] === -r[0] && ai.next[1] === -r[1]) ? -1 : 0;
  }
  // drop a car onto the road near a reference car: behind it in its lane, or on the opposite side approaching
  spawnNear(ai, ref, back, opposite, lane) {
    const d = opposite ? [-ref.d[0], -ref.d[1]] : ref.d;
    let i = opposite ? ref.i + ref.d[0] : ref.i, j = opposite ? ref.j + ref.d[1] : ref.j;
    const sRef = opposite ? (ref.len || 34) - ref.s : ref.s;            // where the scene is along this segment
    let sv = sRef - back;
    if (sv < 0) {                                          // spill back onto the previous block, heading straight on
      i -= d[0]; j -= d[1]; if (!this.valid(i, j, d)) return false;
      this.startSeg(ai, i, j, d, lane ?? (opposite ? 1.75 : ref.off)); ai.next = d; ai.blink = 0; sv = ai.len + sv; if (sv < 0) return false;
    } else this.startSeg(ai, i, j, d, lane ?? (opposite ? 1.75 : ref.off));
    ai.s = Math.min(sv, ai.len - 1); ai.speed = opposite ? ai.cruise * 0.6 : 0; ai.wait = 0; return true;
  }
  startTurn(ai) {
    const F = ai.follow && ai.follow.trail, d = ai.d, bi = ai.i + d[0], bj = ai.j + d[1];
    const d2 = (F && F[bi + ',' + bj]) || ai.next, nk = (bi + d2[0]) + ',' + (bj + d2[1]);   // a chasing car takes the same turns as the car it follows
    const d3 = (F && F[nk] && this.valid(bi + d2[0], bj + d2[1], F[nk])) ? F[nk] : this.pickNext(bi + d2[0], bj + d2[1], d2);
    if (ai.trail) { ai.trail[bi + ',' + bj] = d2; ai.trail[nk] = d3; }
    const off2 = this.laneFor(d2, d3);
    const B = nodePos(bi, bj), r2 = right(d2);
    const X = new THREE.Vector3(B.x + d2[0] * 7 + r2[0] * off2, 0, B.z + d2[1] * 7 + r2[1] * off2);
    const E = ai.E;
    let C;
    if (same(d, d2)) C = E.clone().lerp(X, 0.5);
    else if (d2[0] === -d[0] && d2[1] === -d[1]) C = new THREE.Vector3(B.x + d[0] * 6, 0, B.z + d[1] * 6);
    else { const t = (X.x - E.x) * d[0] + (X.z - E.z) * d[1]; C = new THREE.Vector3(E.x + d[0] * t, 0, E.z + d[1] * t); }
    ai.curve = new THREE.QuadraticBezierCurve3(E.clone(), C, X);
    ai.clen = ai.curve.getLength(); ai.phase = 'turn'; ai.t = 0;
    ai.plan = { bi, bj, d2, off2, d3 };
  }
  // a junction run by hand (signals out): each approach direction has its own GO / STOP
  lightFor(ai) {
    const J = this.junc;
    if (J && ai.i + ai.d[0] === J.i && ai.j + ai.d[1] === J.j) { const k = ai.d[0] + ',' + ai.d[1]; if (!J.go.has(k)) return 'Red'; if (J.busy && [...J.busy].some(b => b !== k)) return 'Red'; return 'Green'; }   // wait for the box to clear
    return this.city.state[ai.d[0] !== 0 ? 'A' : 'B'];
  }
  // stack a car in the queue on one approach of a node (used to build jams)
  queueAt(ai, i, j, d, k) {
    const a = i - d[0], b = j - d[1]; if (!this.valid(a, b, d)) return false;
    // join the back of the shorter lane, behind the real last car (never on top of one)
    const tail = off => { let m = null; for (const o of this.cars) if (o !== ai && !o.asleep && o.i === a && o.j === b && o.d[0] === d[0] && o.d[1] === d[1] && Math.abs(o.off - off) < 1 && (o.phase === 'road' || o.phase === 'turn')) m = Math.min(m ?? 1e9, o.phase === 'turn' ? 0 : o.s); return m; };
    const lanes = [1.75, 5.25].map(off => { const t = tail(off); return [off, t === null ? null : t - 7.4]; });
    let best = null; for (const [off, s] of lanes) { const sv = s === null ? 9999 : s; if (sv > 3 && (!best || sv > best[1])) best = [off, sv]; }
    if (!best) return false;
    this.startSeg(ai, a, b, d, best[0]);
    ai.s = Math.min(ai.len - 1, best[1]); ai.speed = 0; ai.wait = 0; ai.committed = false; ai.greenT = 0; return true;
  }
  update(dt, player, others, wet = 0) {
    const st = this.city.state;
    const all = this.cars.filter(a => !a.asleep).map(a => ({ x: a.x, z: a.z, ref: a })).concat(others);
    for (const ai of this.cars) {
      if (ai.asleep) { ai.v.root.visible = false; continue; }
      const dodging = (ai.dodgeC || 0) > 1;
      ai.boxStuck = ai.phase === 'turn' && ai.speed < 0.3 ? (ai.boxStuck || 0) + dt : 0;
      if (ai.boxStuck > 2.5) ai.squeeze = 3; else if (ai.squeeze > 0) ai.squeeze -= dt; if (ai.phase !== 'turn') ai.squeeze = 0;
      // leader search
      const hx = Math.cos(ai.h), hz = -Math.sin(ai.h);
      let gap = 99;
      for (const o of all) {
        if (o.ref === ai) continue;
        if (dodging && o.ref && (o.ref.stalled || (ai.ghost > 0 && Math.cos(o.ref.h - ai.h) < 0))) continue;
        if (ai.squeeze > 0 && o.ref && typeof o.ref === 'object' && (o.ref.phase === 'turn' || o.ref.squeeze > 0)) continue;   // gridlocked in a junction box: squeeze out
        const rx = o.x - ai.x, rz = o.z - ai.z;
        const ahead = rx * hx + rz * hz; if (ahead <= 0 || ahead > 30) continue;
        const lat = Math.abs(rx * hz - rz * hx);
        if (lat < (ai.phase === 'turn' ? 2.6 : 2.0)) gap = Math.min(gap, ahead - 5);
      }
      let target = (ai.phase === 'turn' ? (same(ai.d, ai.next) ? ai.cruise : 6.5) : ai.cruise) * (1 - wet * 0.2);
      if (ai.phase === 'road') {
        const J = this.junc, man = J && ai.i + ai.d[0] === J.i && ai.j + ai.d[1] === J.j;   // hand-run junction: keep the old stopping point (no crossing there)
        const toStop = ai.len - ai.s, stopD = !man && toStop - SL > -0.5 ? toStop - SL : toStop;   // already over the line: creep to the box edge as before
        const light = this.lightFor(ai);
        if (ai.rogue) ai.committed = true;     // fleeing / speeding drivers run the lights
        ai.greenT = light === 'Green' ? ai.greenT + dt : 0;
        if (ai.speed < 0.5 && light === 'Green' && ai.greenT < ai.react) target = 0;   // reaction time when it turns green
        if (!ai.committed && toStop < 45) {
          if (light === 'Green') { if (toStop < 3) ai.committed = true; }
          else if (light === 'Amber' && stopD < ai.speed * ai.speed / 8 + 1) ai.committed = true;
          else target = Math.min(target, Math.sqrt(Math.max(0, 2 * 4.5 * (stopD - 0.5))));
        }
        if (!ai.committed && light !== 'Green' && stopD < 0.6) target = 0;
        if (ai.emStop > 0) {   // an emergency vehicle is coming through this junction: hold at the line even on green
          ai.emStop -= dt; ai.committed = false;
          target = Math.min(target, stopD < 0.4 ? 0 : Math.sqrt(Math.max(0, 2 * 6.5 * (stopD - 0.4))));
        }
      }
      target = Math.min(target, Math.max(0, gap * (ai.style > 1 ? 1.05 : 0.9)));
      if (ai.vcap != null) target = Math.min(target, ai.vcap);
      if (ai.holdAt != null) target = Math.min(target, ai.holdAt < 0.6 ? 0 : Math.sqrt(2 * 4 * ai.holdAt));
      if (dodging) target = Math.min(target, 7);
      ai.dodgeC = (ai.dodgeC || 0) + Math.max(-dt * 1.6, Math.min(dt * 1.6, (ai.dodge || 0) - (ai.dodgeC || 0)));
      if (ai.wait > 0) { ai.wait -= dt; target = 0; }
      if (ai.stalled) target = 0; else if (ai.yieldT > 0) { ai.yieldT -= dt; target = Math.min(target, ai.pull > 0.8 ? 0 : 4); }
      if (ai.pulled) target = Math.min(target, ai.pull > 0.8 ? 0 : 5);
      ai.pull = Math.max(0, Math.min(1, (ai.pull || 0) + ((ai.pulled || (ai.yieldT > 0 && !ai.stalled)) && ai.phase === 'road' ? dt * 0.9 : -dt * 0.35)));
      const acc = target > ai.speed ? 2.6 * ai.style : -7;
      ai.speed = Math.max(0, ai.speed + Math.sign(target - ai.speed) * Math.min(Math.abs(target - ai.speed), Math.abs(acc) * dt));
      ai.braking = target < ai.speed - 0.5 || ai.speed < 0.3;
      // advance
      if (ai.phase === 'road') {
        ai.s += ai.speed * dt;
        if (ai.s >= ai.len) {
          if (!(ai.emStop > 0) && (ai.committed || this.lightFor(ai) === 'Green')) { const J = this.junc; if (J && ai.i + ai.d[0] === J.i && ai.j + ai.d[1] === J.j) { const key = ai.d[0] + ',' + ai.d[1]; J.passed[key] = (J.passed[key] || 0) + 1; ai.jFrom = key; } else ai.jFrom = null; this.startTurn(ai); } else ai.s = ai.len;
        }
        if (ai.phase === 'road') {
          const p = ai.S.clone().lerp(ai.E, Math.min(1, ai.s / ai.len));
          const po = ai.pull * Math.max(0, 6.1 - ai.off) - (ai.dodgeC || 0); ai.x = p.x - ai.d[1] * po; ai.z = p.z + ai.d[0] * po; ai.h = Math.atan2(-ai.d[1], ai.d[0]);
        }
      }
      if (ai.phase === 'turn') {
        ai.t += ai.speed * dt / ai.clen;
        if (ai.t >= 1) {
          const pl = ai.plan;
          this.startSeg(ai, pl.bi, pl.bj, pl.d2, pl.off2);
          ai.next = pl.d3;
          const p = ai.S; ai.x = p.x; ai.z = p.z; ai.h = Math.atan2(-pl.d2[1], pl.d2[0]);
        } else {
          const p = ai.curve.getPoint(ai.t), tg = ai.curve.getTangent(ai.t);
          ai.x = p.x; ai.z = p.z; ai.h = Math.atan2(-tg.z, tg.x);
        }
      }
      // visuals
      const v = ai.v;
      v.root.position.set(ai.x, this.city.groundY(ai.x, ai.z) > 0 ? 0.15 : 0, ai.z);
      v.root.rotation.y = ai.h;
      ai.spin += ai.speed * dt / v.r;
      v.wheelSpin(ai.spin, ai.phase === 'turn' && !same(ai.d, ai.next) ? (same(ai.next, right(ai.d)) ? -0.35 : 0.35) : 0);
      v.setBrake(ai.braking);
      v.setBlink && v.setBlink(ai.stalled || ai.pulled ? 2 : ai.pull > 0.05 && ai.yieldT > 0 ? 1 : ai.dodgeC > 0.3 && !ai.noBlink ? -1 : ai.phase === 'road' && ai.len - ai.s < 45 || ai.phase === 'turn' ? ai.blink : 0);
      v.update && v.update(dt);
      const far = Math.hypot(ai.x - player.x, ai.z - player.z) > 320;
      v.root.visible = !far;
    }
  }
}
