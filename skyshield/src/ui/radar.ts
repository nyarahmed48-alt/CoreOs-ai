import type { Game } from '../core/game';

/** Tactical radar scope: coverage rings, blind spots, sweep, classified blips, fires, DOT closures. */
export class RadarScope {
  ctx: CanvasRenderingContext2D; range = 30000; private sweep = 0; private ranges = [6000, 30000, 110000];
  constructor(private game: Game, public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('click', () => { const i = this.ranges.indexOf(this.range); this.range = this.ranges[(i + 1) % this.ranges.length]; });
  }
  draw(dt: number) {
    const g = this.game; const c = this.ctx; const W = this.canvas.width, H = this.canvas.height; const cx = W / 2, cy = H / 2; const R = W / 2 - 4; const s = R / this.range;
    const map = (x: number, z: number): [number, number] => [cx + x * s, cy + z * s];
    c.clearRect(0, 0, W, H);
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.clip();
    c.fillStyle = 'rgba(4,14,10,0.92)'; c.fillRect(0, 0, W, H);
    // range rings
    c.strokeStyle = 'rgba(60,255,140,0.12)'; c.lineWidth = 1; for (let k = 1; k <= 4; k++) { c.beginPath(); c.arc(cx, cy, R * k / 4, 0, 7); c.stroke(); }
    c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy + R); c.stroke();
    // city
    const h = g.city.half; const [x0, y0] = map(-h, -h); c.strokeStyle = 'rgba(160,200,190,0.45)'; c.strokeRect(x0, y0, h * 2 * s, h * 2 * s);
    if (this.range <= 6000) { c.strokeStyle = 'rgba(120,150,140,0.25)'; for (const e of g.roads.edges) { const A = g.roads.nodes[e.a], B = g.roads.nodes[e.b]; c.lineWidth = e.highway ? 2 : 0.6; c.beginPath(); c.moveTo(...map(A.x, A.z)); c.lineTo(...map(B.x, B.z)); c.stroke(); } }
    // closures and debris
    c.lineWidth = 3; for (const e of g.roads.edges) { if (!g.emergency.closures.has(e.id) && e.blocked <= 0 && !g.emergency.pendingClose.has(e.id)) continue; const A = g.roads.nodes[e.a], B = g.roads.nodes[e.b]; c.strokeStyle = e.blocked > 0 ? '#ff5030' : g.emergency.pendingClose.has(e.id) ? 'rgba(255,190,40,0.5)' : '#ffb020'; c.beginPath(); c.moveTo(...map(A.x, A.z)); c.lineTo(...map(B.x, B.z)); c.stroke(); }
    // radar coverage (for RCS 0.1 at 300 m) and status
    for (const r of g.defense.radars) { const [x, y] = map(r.pos.x, r.pos.z); const cov = Math.min(r.range * Math.pow(0.1, 0.25), 4120 * (Math.sqrt(r.pos.y + 10) + Math.sqrt(300)));
      c.setLineDash(r.alive ? [] : [4, 4]); c.strokeStyle = r.alive ? 'rgba(60,255,140,0.35)' : 'rgba(255,60,60,0.6)'; c.beginPath(); c.arc(x, y, cov * s, 0, 7); c.stroke(); c.setLineDash([]);
      c.fillStyle = r.alive ? '#3cff8c' : '#ff3c3c'; c.fillRect(x - 3, y - 3, 6, 6); }
    // batteries
    for (const b of g.defense.batteries) { const [x, y] = map(b.pos.x, b.pos.z); c.fillStyle = !b.alive ? '#ff3c3c' : b.ammo <= 0 ? '#888' : b.kind === 'ciws' ? '#9cf' : b.kind === 'abm' ? '#f9c' : '#6cf'; c.beginPath(); c.moveTo(x, y - 4); c.lineTo(x + 4, y + 3); c.lineTo(x - 4, y + 3); c.fill(); }
    // facilities
    for (const f of g.infra.list) { if (!['powerplant', 'substation', 'gasfield', 'water', 'comms', 'hospital', 'tankfarm'].includes(f.kind)) continue; const [x, y] = map(f.pos.x, f.pos.z); c.fillStyle = g.infra.online(f) ? 'rgba(120,200,255,0.8)' : '#ff4040'; c.beginPath(); c.arc(x, y, 2.5, 0, 7); c.fill(); }
    // fires
    for (const f of g.fx.fires) { const [x, y] = map(f.pos.x, f.pos.z); c.fillStyle = `rgba(255,${f.gas ? 80 : 140},20,${0.4 + f.intensity * 0.5})`; c.beginPath(); c.arc(x, y, 2 + f.intensity * 3, 0, 7); c.fill(); }
    // responding emergency vehicles
    for (const u of g.emergency.units) { if (u.state === 'idle') continue; const [x, y] = map(u.pos.x, u.pos.z); c.fillStyle = u.kind === 'police' ? '#4a7bff' : u.kind === 'ems' ? '#ffffff' : u.kind === 'dot' || u.kind === 'utility' ? '#ffb020' : '#ff3a2a'; c.fillRect(x - 1.5, y - 1.5, 3, 3); }
    // armour: enemy red squares, army green squares; friendly aircraft white crosses
    for (const u of g.ground.units) { if (!u.alive) continue; const [x, y] = map(u.pos.x, u.pos.z); c.fillStyle = u.side === 'enemy' ? '#ff3a2a' : '#3cff8c'; c.fillRect(x - 2.5, y - 2.5, 5, 5); }
    c.strokeStyle = '#ffffff'; for (const a of g.air.crafts) { if (!a.alive || a.state === 'idle') continue; const [x, y] = map(a.pos.x, a.pos.z); c.beginPath(); c.moveTo(x - 3, y); c.lineTo(x + 3, y); c.moveTo(x, y - 3); c.lineTo(x, y + 3); c.stroke(); }
    // interceptors
    c.fillStyle = '#ffffff'; for (const i of g.defense.interceptors) { const [x, y] = map(i.pos.x, i.pos.z); c.fillRect(x - 1, y - 1, 2, 2); }
    // sweep
    this.sweep += dt * 1.6; const a = this.sweep; const grd = c.createConicGradient ? c.createConicGradient(a - 0.6, cx, cy) : null;
    if (grd) { grd.addColorStop(0, 'rgba(60,255,140,0)'); grd.addColorStop(0.09, 'rgba(60,255,140,0.18)'); grd.addColorStop(0.1, 'rgba(60,255,140,0)'); c.fillStyle = grd; c.fillRect(0, 0, W, H); }
    c.strokeStyle = 'rgba(60,255,140,0.6)'; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); c.stroke();
    // threat blips — only radar-detected tracks are shown (blind spots stay blind)
    for (const t of g.threats.active) { if (!t.detected || t.t < 0) continue; const [x, y] = map(t.pos.x, t.pos.z); const sp = t.vel.length();
      c.fillStyle = sp > 1200 ? '#ff3df0' : sp > 500 ? '#ff6a3a' : sp > 150 ? '#ffc040' : '#7cff7c';
      if (sp > 500) { c.beginPath(); const hd = Math.atan2(t.vel.z, t.vel.x); c.moveTo(x + Math.cos(hd) * 6, y + Math.sin(hd) * 6); c.lineTo(x + Math.cos(hd + 2.5) * 4, y + Math.sin(hd + 2.5) * 4); c.lineTo(x + Math.cos(hd - 2.5) * 4, y + Math.sin(hd - 2.5) * 4); c.fill(); }
      else { c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fill(); }
      c.strokeStyle = c.fillStyle; c.globalAlpha = 0.5; c.beginPath(); c.moveTo(x, y); c.lineTo(x + t.vel.x * s * 8, y + t.vel.z * s * 8); c.stroke(); c.globalAlpha = 1;
      if (g.selected === t) { c.strokeStyle = '#fff'; c.strokeRect(x - 6, y - 6, 12, 12); } }
    // camera footprint
    const cp = g.camera.position; const [px, py] = map(cp.x, cp.z); c.fillStyle = '#fff'; c.beginPath(); c.arc(px, py, 2, 0, 7); c.fill();
    c.restore();
    c.strokeStyle = 'rgba(60,255,140,0.5)'; c.lineWidth = 1.5; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
    c.fillStyle = 'rgba(60,255,140,0.8)'; c.font = '10px monospace'; c.fillText(`${this.range / 1000} km`, 8, H - 8); c.fillText('N', cx - 3, 12);
  }
}
