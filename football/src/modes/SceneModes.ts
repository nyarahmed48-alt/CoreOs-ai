import * as THREE from 'three';
import { PHYS, PITCH } from '../config/constants';
import { dirToYaw } from '../core/math';
import { TEAMS, buildSquad, type TeamInfo } from '../entities/TeamsData';
import { kitDistance } from '../entities/Kits';
import type { GameContext } from '../game/GameContext';
import type { WorldConfig } from '../game/MatchWorld';
import { showMessage } from '../ui/Screens';
import { BaseMode } from './BaseMode';

/**
 * Menu backdrop: a live CPU-vs-CPU match under the stadium lights, filmed by
 * the slow orbiting menu camera. Out-of-play simply re-centres the ball.
 */
export class AttractMode extends BaseMode {
  readonly title = 'Attract';
  private resetT = 0;

  constructor(ctx: GameContext, config: WorldConfig) {
    const a = TEAMS[Math.floor(Math.random() * 6)]!;
    let b = TEAMS[6 + Math.floor(Math.random() * 6)]!;
    if (a.id === b.id) b = TEAMS[13]!;
    super(ctx, config, [
      { info: a, kit: a.home, formation: a.formation, profiles: buildSquad(a), human: false, statBoost: 0 },
      { info: b, kit: kitDistance(a.home.shirt, b.home.shirt) < 0.45 ? b.away : b.home, formation: b.formation, profiles: buildSquad(b), human: false, statBoost: 0 },
    ]);
    this.setupTeamBrains(null);
    this.gameplayCamera = 'menu';
    this.allowReplayKey = false;
  }

  override enter(): void {
    super.enter();
    this.ctx.hud.show(false);
    for (const t of this.world.teams) {
      if (!t) continue;
      t.players.forEach((p, i) => {
        const s = t.slotWorld(i);
        p.teleport(s.x, s.z, dirToYaw(t.attackDir, 0));
      });
    }
    this.world.ball.place(0, PHYS.BALL_RADIUS, 0);
    this.unsubs.push(
      this.world.events.on('goalLine', () => { this.resetT = 2.5; this.world.stadium.celebrate(1); }),
      this.world.events.on('ballOut', () => { this.resetT = 1; }),
    );
  }

  override fixedUpdate(dt: number): void {
    if (this.resetT > 0) {
      this.resetT -= dt;
      if (this.resetT <= 0) {
        this.world.ball.place(0, PHYS.BALL_RADIUS, 0);
        this.world.setOwner(null, true);
        this.world.ballInPlay = true;
        for (const g of this.world.goals) g.net.reset();
      }
    }
    const humanP = null;
    for (const ai of this.ais) ai.update(dt, 'play', humanP);
    for (const gk of this.gks) gk.update(dt, 'play');
    this.world.step(dt);
  }

  override frameUpdate(dt: number, alpha: number): void {
    this.ctx.camera.update(dt, this.cameraContext());
    this.world.sync(alpha, dt, this.ctx.camera.camera, this.world.ballMesh.mesh.position);
    this.world.excitement = 0.35;
    this.ctx.audio.setExcitement(0.3);
    this.ctx.audio.update(dt);
  }
}

/** Post-final trophy celebration: podium, golden cup, confetti, orbit camera. */
export class TrophyScene extends BaseMode {
  readonly title = 'Champions';
  private confetti: THREE.InstancedMesh;
  private confettiData: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3 }[] = [];
  private trophy: THREE.Group;
  private jumpT = 0;

  constructor(ctx: GameContext, config: WorldConfig, private readonly team: TeamInfo) {
    super(ctx, config, [{ info: team, kit: team.home, formation: team.formation, profiles: buildSquad(team), human: false, statBoost: 0 }]);
    this.gameplayCamera = 'trophy';
    this.allowReplayKey = false;
    // podium + trophy
    this.trophy = new THREE.Group();
    const podium = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 0.6, 48), new THREE.MeshStandardMaterial({ color: 0x1b2233, roughness: 0.35, metalness: 0.5 }));
    podium.position.y = 0.3;
    podium.receiveShadow = true;
    this.trophy.add(podium);
    const gold = new THREE.MeshPhysicalMaterial({ color: 0xffc84a, metalness: 1, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 });
    const profile: THREE.Vector2[] = [];
    const pts = [[0, 0], [0.28, 0], [0.3, 0.06], [0.18, 0.1], [0.12, 0.35], [0.1, 0.55], [0.14, 0.62], [0.32, 0.8], [0.42, 1.05], [0.44, 1.2], [0.4, 1.22], [0.36, 1.08], [0.26, 0.86], [0.02, 0.8]];
    for (const [x, y] of pts) profile.push(new THREE.Vector2(x!, y!));
    const cup = new THREE.Mesh(new THREE.LatheGeometry(profile, 64), gold);
    cup.position.y = 0.6;
    cup.scale.setScalar(1.25);
    cup.castShadow = true;
    this.trophy.add(cup);
    for (const s of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 12, 32, Math.PI * 1.2), gold);
      handle.position.set(s * 0.5, 1.75, 0);
      handle.rotation.z = s > 0 ? -Math.PI / 2 + 0.2 : Math.PI / 2 - 0.2 + Math.PI;
      this.trophy.add(handle);
    }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4, 1.5), toneMapped: false }));
    star.position.y = 2.25;
    this.trophy.add(star);
    this.world.scene.add(this.trophy);
    // confetti
    const n = 1800;
    this.confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.07), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), n);
    const c = new THREE.Color();
    const pal = [team.home.shirt, team.home.secondary, '#ffd400', '#ffffff', '#22d3ee'];
    for (let i = 0; i < n; i++) {
      this.confettiData.push({
        p: new THREE.Vector3((Math.random() - 0.5) * 40, 5 + Math.random() * 25, (Math.random() - 0.5) * 30),
        v: new THREE.Vector3((Math.random() - 0.5) * 0.6, -1 - Math.random() * 1.2, (Math.random() - 0.5) * 0.6),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      });
      c.set(pal[i % pal.length]!).multiplyScalar(1.6);
      this.confetti.setColorAt(i, c);
    }
    this.confetti.frustumCulled = false;
    this.world.scene.add(this.confetti);
  }

  override enter(): void {
    super.enter();
    const { hud, camera } = this.ctx;
    hud.configure({ scoreboard: false, radar: false, player: false });
    hud.bigMessage('CHAMPIONS!', this.team.name, 6);
    this.ctx.audio.goal();
    this.world.stadium.celebrate(1.2);
    this.world.ball.place(0, PHYS.BALL_RADIUS, 6);
    this.world.ball.frozen = true;
    const team = this.world.teams[0]!;
    team.players.forEach((p, i) => {
      const a = (i / team.players.length) * Math.PI * 2;
      const r = 4.5 + (i % 2) * 1.2;
      p.teleport(Math.cos(a) * r, Math.sin(a) * r, dirToYaw(-Math.cos(a), -Math.sin(a)));
      p.setAction('celebrate', 999);
    });
    camera.orbitTarget.set(0, 1.6, 0);
    camera.orbitDist = 13;
    camera.orbitPitch = 0.28;
    camera.setMode('trophy', true);
    showMessage(this.ctx.overlay, 'CHAMPIONS!', `${this.team.name} have won the Championship. A night to remember.`, [
      { label: 'Main Menu', fn: () => { this.ctx.closeOverlay(); this.ctx.toMenu(); } },
    ]);
    this.ctx.overlay.style.background = 'transparent';
    this.ctx.overlay.style.backdropFilter = 'none';
    this.ctx.overlay.style.alignItems = 'flex-end';
  }

  override fixedUpdate(dt: number): void {
    this.jumpT -= dt;
    const team = this.world.teams[0]!;
    if (this.jumpT <= 0) {
      this.jumpT = 0.25;
      const p = team.players[Math.floor(Math.random() * team.players.length)]!;
      p.doJump(0.35 + Math.random() * 0.3);
    }
    for (const p of team.players) p.actionTime = 0;
    this.world.step(dt);
  }

  override frameUpdate(dt: number, alpha: number): void {
    super.frameUpdate(dt, alpha);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    this.confettiData.forEach((c, i) => {
      c.p.addScaledVector(c.v, dt);
      c.p.x += Math.sin(c.p.y * 0.8 + i) * dt * 0.4;
      c.r.x += c.w.x * dt; c.r.y += c.w.y * dt; c.r.z += c.w.z * dt;
      if (c.p.y < 0.05) c.p.y = 25 + Math.random() * 5;
      q.setFromEuler(c.r);
      m.compose(c.p, q, s);
      this.confetti.setMatrixAt(i, m);
    });
    this.confetti.instanceMatrix.needsUpdate = true;
    this.trophy.rotation.y += dt * 0.4;
    void PITCH;
  }

  override exit(): void {
    this.ctx.overlay.style.background = '';
    this.ctx.overlay.style.backdropFilter = '';
    this.ctx.overlay.style.alignItems = '';
    super.exit();
  }
}
