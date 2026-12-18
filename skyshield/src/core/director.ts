import * as THREE from 'three';
import type { Game } from './game';

/** Cinematic director: scores dramatic moments and (optionally) cuts to them in slow motion. */
export class Director {
  moments: { pos: THREE.Vector3; score: number; label: string; time: number }[] = [];
  private slowT = 0; private prevScale = 1; private cooldown = 0;
  constructor(private game: Game) {}
  event(pos: THREE.Vector3, score: number, label: string) {
    const g = this.game; this.moments.push({ pos: pos.clone(), score, label, time: g.time }); if (this.moments.length > 40) this.moments.shift();
    const auto = g.settings.autoDirector || g.settings.npc === 'CINEMATIC';
    if (score >= 40) g.ui.highlight(label, () => this.focus(this.moments[this.moments.length - 1]));
    if (auto && score >= 30 && this.cooldown <= 0) this.focus(this.moments[this.moments.length - 1]);
  }
  focus(m: { pos: THREE.Vector3; label: string }) {
    const g = this.game; this.cooldown = 6;
    g.cams.eventCam(m.pos);
    if (this.slowT <= 0) this.prevScale = g.timeScale; g.timeScale = 0.3; this.slowT = 2.8;
    g.ui.toast(`🎬 ${m.label}`, 'info');
  }
  best() { return [...this.moments].sort((a, b) => b.score - a.score)[0]; }
  update(rdt: number) { this.cooldown -= rdt; if (this.slowT > 0) { this.slowT -= rdt; if (this.slowT <= 0) this.game.timeScale = this.prevScale; } }
}
