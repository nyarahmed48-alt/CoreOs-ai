import * as THREE from 'three';
import type { Game } from '../core/game';
import type { ThreatKind, Target } from './threats';
import { rand } from '../core/rng';

export type Preset = 'SWARM' | 'BALLISTIC' | 'COMBINED' | 'INFRA' | 'FIRESTORM' | 'GROUND' | 'SANDBOX';
export const PRESETS: Record<Preset, string> = {
  SWARM: 'Swarm Attack', BALLISTIC: 'Ballistic Barrage', COMBINED: 'Combined Arms', INFRA: 'Infrastructure Strike', FIRESTORM: 'Firestorm (incendiary)', GROUND: 'Ground Assault + Air Support', SANDBOX: 'Custom Sandbox',
};
type Focus = 'infra' | 'city' | 'defense' | 'mixed';
interface Spawn { at: number; kind: ThreatKind; count: number; bearing: number; focus: Focus; spacing: number; column?: number }
export type WaveState = 'IDLE' | 'ACTIVE' | 'RECOVERY';

export class WaveDirector {
  state: WaveState = 'IDLE'; wave = 0; preset: Preset = 'COMBINED'; difficulty = 1; t = 0;
  private plan: Spawn[] = []; recoveryT = 0; private quietT = 0;
  constructor(private game: Game) {}

  pickTarget(focus: Focus): Target {
    const g = this.game; const r = Math.random;
    const infra = g.infra.list.filter(f => f.hp > 0 && f.kind !== 'school');
    if (focus === 'defense' || (focus === 'mixed' && r() < 0.15)) {
      const d = [...g.defense.radars, ...g.defense.batteries].filter(a => a.alive); if (d.length) { const a = d[Math.floor(r() * d.length)]; return { kind: 'defense', pos: a.pos.clone().setY(2), id: a.id, label: a.name }; }
    }
    if (focus === 'infra' || (focus === 'mixed' && r() < 0.45)) {
      // weight by strategic value
      const tot = infra.reduce((s, f) => s + g.infra.value(f), 0); let x = r() * tot;
      for (const f of infra) { x -= g.infra.value(f); if (x <= 0) { const tank = f.tanks.filter(t => t.alive); const p = tank.length && r() < 0.7 ? tank[Math.floor(r() * tank.length)].pos.clone() : f.pos.clone().add(new THREE.Vector3(rand(-f.w, f.w) * 0.3, 0, rand(-f.d, f.d) * 0.3)).setY(Math.min(f.h, 8)); return { kind: 'facility', pos: p, id: f.id, label: f.name }; } }
    }
    const b = g.city.randomBuilding(r, focus === 'city' ? 20 : 0);
    return { kind: 'building', pos: new THREE.Vector3(b.def.x + rand(-b.def.w, b.def.w) * 0.3, b.def.h * rand(0.3, 0.95), b.def.z + rand(-b.def.d, b.def.d) * 0.3), id: b.def.id, label: `Building #${b.def.id}` };
  }

  private build(p: Preset) {
    const D = this.difficulty * (1 + (this.wave - 1) * 0.15); const n = (x: number) => Math.max(1, Math.round(x * D));
    const B = () => rand(0, Math.PI * 2); const b1 = B(), b2 = b1 + rand(1.4, 2.2), b3 = b1 - rand(1.4, 2.2);
    const s: Spawn[] = [];
    const add = (at: number, kind: ThreatKind, count: number, bearing: number, focus: Focus, spacing = 1.5) => s.push({ at, kind, count, bearing, focus, spacing });
    switch (p) {
      case 'SWARM': add(0, 'micro', n(10), b1, 'city', 0.6); add(8, 'fpv', n(10), b2, 'mixed', 0.5); add(20, 'vtol', n(2), b3, 'infra', 4); add(4, 'loiter', n(8), b1, 'mixed', 0.8); add(14, 'loiter', n(10), b2, 'infra', 0.7); add(24, 'loiter', n(8), b3, 'defense', 0.8); add(30, 'heavy', n(2), b2, 'infra', 6); add(40, 'jetdrone', n(4), b1, 'mixed', 2); break;
      case 'BALLISTIC': add(0, 'rocket', n(12), b1, 'city', 0.25); add(8, 'ballistic', n(2), b2, 'infra', 4); add(18, 'rocket', n(14), b3, 'mixed', 0.2); add(26, 'ballistic', n(2), b1, 'city', 3); add(34, 'hypersonic', n(1), b2, 'infra', 5); add(46, 'hypersonic', n(1), b3, 'defense', 5); break;
      case 'COMBINED': add(0, 'loiter', n(6), b1, 'mixed', 0.9); add(6, 'cruise', n(3), b2, 'infra', 3); add(12, 'rocket', n(10), b3, 'city', 0.3); add(16, 'cluster', n(2), b1, 'city', 1.5); add(22, 'firedrone', n(3), b2, 'city', 1.2); add(18, 'jetdrone', n(3), b1, 'mixed', 2); add(24, 'supersonic', n(2), b2, 'infra', 3); add(30, 'heavy', n(1), b3, 'infra', 0); add(32, 'stealth', n(1), b1, 'infra', 0); add(40, 'ballistic', n(1), b2, 'city', 0); add(52, 'hypersonic', n(1), b3, 'infra', 0); break;
      case 'INFRA': add(0, 'arm', n(2), b2, 'defense', 2); add(0, 'cruise', n(4), b1, 'infra', 2.5); add(5, 'jetdrone', n(4), b2, 'defense', 2); add(12, 'cruise', n(4), b3, 'infra', 2.5); add(20, 'supersonic', n(3), b1, 'infra', 3); add(28, 'stealth', n(2), b2, 'infra', 6); add(36, 'ballistic', n(1), b3, 'infra', 0); add(44, 'loiter', n(8), b1, 'infra', 0.6); break;
      case 'FIRESTORM': add(0, 'firedrone', n(6), b1, 'city', 0.9); add(8, 'firemissile', n(3), b2, 'city', 1.5); add(16, 'firedrone', n(6), b3, 'infra', 0.9); add(26, 'firemissile', n(4), b1, 'mixed', 1.2); add(34, 'cluster', n(2), b2, 'city', 2); add(42, 'firedrone', n(8), b2, 'city', 0.6); break;
      case 'GROUND': s.push({ at: 0, kind: 'rocket', count: 0, bearing: 0, focus: 'city', spacing: 0, column: n(8) }); add(15, 'attackheli', n(2), b1, 'defense', 3); s.push({ at: 30, kind: 'rocket', count: 0, bearing: 0, focus: 'city', spacing: 0, column: n(6) }); add(40, 'strikejet', n(2), b2, 'infra', 4); add(55, 'attackheli', n(2), b3, 'defense', 3); add(70, 'cruise', n(2), b1, 'infra', 3); break;
      case 'SANDBOX': break;
    }
    return s;
  }

  start(p: Preset = this.preset) {
    if (this.state === 'ACTIVE') return;
    this.preset = p; this.wave++; this.state = 'ACTIVE'; this.t = 0; this.quietT = 0; this.plan = this.build(p);
    this.game.events.emit('waveStart', this.wave, p);
    if (this.game.settings.autoSirens) this.game.sirens.set('INCOMING'); else this.game.ui.toast('🔇 Sirens are off — civilians have not been warned to shelter', 'warn');
    if (p !== 'SANDBOX') this.game.ui.toast('Threats inbound — follow the arrows, or tap “2 Wave Chase” to ride along', 'info');
  }
  end(report = true) {
    if (this.state !== 'ACTIVE') return;
    this.plan = []; for (const t of this.game.threats.active) this.game.threats.remove(t, false);
    this.game.defense.clear(); this.state = 'RECOVERY'; this.recoveryT = 0;
    for (const u of this.game.ground.units) if (u.side === 'enemy' && u.alive) this.game.ground.damage(u, 1e6);
    if (this.game.settings.autoSirens || this.game.sirens.state === 'INCOMING') this.game.sirens.set('ALLCLEAR');
    this.game.events.emit('waveEnd', this.wave, report);
  }
  /** Manual spawn (attack spawner / sandbox). */
  spawnManual(kind: ThreatKind, count: number, target?: Target) {
    if (this.state !== 'ACTIVE') { this.preset = 'SANDBOX'; this.start('SANDBOX'); }
    const bearing = rand(0, Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const tg = target ? { ...target, pos: target.pos.clone().add(new THREE.Vector3(rand(-1, 1) * (count > 1 ? 30 : 0), 0, rand(-1, 1) * (count > 1 ? 30 : 0))) } : this.pickTarget('mixed');
      this.game.threats.spawn(kind, tg, bearing + rand(-0.1, 0.1), this.formation(kind, i), i * (kind === 'rocket' || kind === 'cluster' || kind === 'firemissile' ? 0.35 : 1.2));
    }
  }
  private formation(kind: ThreatKind, i: number) {
    const sp = kind === 'micro' || kind === 'fpv' ? 25 : kind === 'loiter' || kind === 'firedrone' ? 45 : 120;
    return new THREE.Vector3(((i % 4) - 1.5) * sp, (i % 3) * 25, Math.floor(i / 4) * sp);
  }

  update(dt: number) {
    const g = this.game;
    if (this.state === 'ACTIVE') {
      this.t += dt;
      for (let i = this.plan.length - 1; i >= 0; i--) {
        const s = this.plan[i]; if (this.t < s.at) continue; this.plan.splice(i, 1);
        if (s.column) { g.ground.spawnColumn(s.column); continue; }
        const shared = s.kind === 'rocket' || s.kind === 'loiter' || s.kind === 'micro' || s.kind === 'fpv' ? this.pickTarget(s.focus) : undefined;
        for (let k = 0; k < s.count; k++) {
          const tg = shared ? { ...shared, pos: shared.pos.clone().add(new THREE.Vector3(rand(-60, 60), 0, rand(-60, 60))) } : this.pickTarget(s.focus);
          g.threats.spawn(s.kind, tg, s.bearing + rand(-0.15, 0.15), this.formation(s.kind, k), k * s.spacing);
        }
        g.ui.toast(`${s.count}× ${g.threatName(s.kind)} launched — bearing ${Math.round(((s.bearing * 180 / Math.PI) % 360 + 360) % 360)}°`, 'alert');
      }
      if (this.plan.length === 0 && this.preset !== 'SANDBOX') { if (g.threats.active.length === 0 && g.ground.enemyAlive === 0) { this.quietT += dt; if (this.quietT > 6) this.end(); } else this.quietT = 0; }
    } else if (this.state === 'RECOVERY') {
      this.recoveryT += dt;
    }
  }
}
