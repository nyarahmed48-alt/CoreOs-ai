import { AI, PITCH } from '../config/constants';
import type { Player } from '../entities/Player';

/**
 * Spatial influence grid (2 m cells) for both teams. Each player projects
 * influence that decays with distance and is skewed along their velocity
 * (where they will be ~0.5 s from now). Used for openness of support spots,
 * dribble lanes and pressing decisions.
 */
export class InfluenceMap {
  readonly cell = AI.INFLUENCE_CELL;
  readonly nx: number;
  readonly nz: number;
  readonly layers: [Float32Array, Float32Array];
  private timer = 0;

  constructor() {
    this.nx = Math.ceil(PITCH.length / this.cell) + 1;
    this.nz = Math.ceil(PITCH.width / this.cell) + 1;
    this.layers = [new Float32Array(this.nx * this.nz), new Float32Array(this.nx * this.nz)];
  }

  update(dt: number, players: readonly Player[], force = false): void {
    this.timer -= dt;
    if (this.timer > 0 && !force) return;
    this.timer = AI.INFLUENCE_UPDATE;
    this.layers[0].fill(0);
    this.layers[1].fill(0);
    for (const p of players) {
      if (!p.active || p.sentOff) continue;
      const layer = this.layers[p.team];
      const px = p.pos.x + p.vel.x * 0.5, pz = p.pos.z + p.vel.z * 0.5;
      const radius = 7 + p.stats.pace * 0.02;
      const i0 = Math.max(0, Math.floor((px - radius + PITCH.halfL) / this.cell));
      const i1 = Math.min(this.nx - 1, Math.ceil((px + radius + PITCH.halfL) / this.cell));
      const j0 = Math.max(0, Math.floor((pz - radius + PITCH.halfW) / this.cell));
      const j1 = Math.min(this.nz - 1, Math.ceil((pz + radius + PITCH.halfW) / this.cell));
      for (let i = i0; i <= i1; i++) {
        const cx = i * this.cell - PITCH.halfL;
        for (let j = j0; j <= j1; j++) {
          const cz = j * this.cell - PITCH.halfW;
          const d = Math.hypot(cx - px, cz - pz);
          if (d < radius) {
            const v = 1 - d / radius;
            layer[j * this.nx + i] = layer[j * this.nx + i]! + v * v;
          }
        }
      }
    }
  }

  sample(team: 0 | 1, x: number, z: number): number {
    const i = Math.max(0, Math.min(this.nx - 1, Math.round((x + PITCH.halfL) / this.cell)));
    const j = Math.max(0, Math.min(this.nz - 1, Math.round((z + PITCH.halfW) / this.cell)));
    return this.layers[team][j * this.nx + i]!;
  }

  /** >0 means `team` controls the space. */
  control(team: 0 | 1, x: number, z: number): number {
    return this.sample(team, x, z) - this.sample((1 - team) as 0 | 1, x, z);
  }

  /** Openness for `team` at a point (1 = nobody from the other side near). */
  openness(team: 0 | 1, x: number, z: number): number {
    const opp = this.sample((1 - team) as 0 | 1, x, z);
    return 1 / (1 + opp * 2.2);
  }
}
