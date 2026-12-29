import * as THREE from 'three';
import type { V3 } from '../physics/vec';
import { TABLE_H } from '../physics/constants';
import { FEED_POS } from '../game/matchSim';
import { Arena, type Theme } from './arena';
import { BallView } from './ballView';
import { CameraRig } from './cameraRig';
import { Fx } from './fx';
import { PaddleView } from './paddle';
import { Post } from './post';
import { PRESETS, guessQuality, type Quality } from './quality';
import { TableView } from './table';
import { ringTexture } from './textures';

export interface TargetSpot { x: number; z: number; r: number; points: number; pop: number }

/** Owns the scene. Everything here only reads game state; nothing here affects the match. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly rig = new CameraRig();
  readonly scene = new THREE.Scene();
  readonly table = new TableView();
  readonly arena = new Arena();
  readonly ball = new BallView();
  readonly fx = new Fx();
  readonly you = new PaddleView(1, false);
  readonly them = new PaddleView(-1, true);
  readonly guess: Quality;
  private post: Post;
  private machine = new THREE.Group();
  private targets: THREE.Mesh[] = [];
  private tableColor = '#15488f';
  quality: Quality = 'medium';

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    this.guess = guessQuality(this.renderer.getContext());
    const r = this.renderer;
    r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.6;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const s = this.scene;
    s.background = new THREE.Color(0x04060b); s.fog = new THREE.Fog(0x05070d, 11, 27);
    const pm = new THREE.PMREMGenerator(r); s.environment = pm.fromScene(Arena.lightRig(), 0.02).texture; pm.dispose(); s.environmentIntensity = 0.62;
    s.add(this.arena.group, this.table.group, this.ball.group, this.you.group, this.them.group, this.fx.group);
    this.buildMachine(); s.add(this.machine);
    const ring = ringTexture();
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), new THREE.MeshBasicMaterial({ map: ring, transparent: true, depthWrite: false, color: 0xffb02e })); m.rotation.x = -Math.PI / 2; m.visible = false; this.targets.push(m); s.add(m); }
    this.post = new Post(r, s, this.rig.cam);
    this.setQuality(this.guess);
  }

  private buildMachine(): void {
    const dark = new THREE.MeshPhysicalMaterial({ color: 0x1a2130, roughness: 0.35, clearcoat: 0.6 }), or = new THREE.MeshStandardMaterial({ color: 0xd94f1c, roughness: 0.4 }), st = new THREE.MeshStandardMaterial({ color: 0xa8b0ba, metalness: 0.9, roughness: 0.3 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; this.machine.add(o); };
    const z = FEED_POS.z - 0.19, y = FEED_POS.y;
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 28, 1, true), st, 0, y, z + 0.08, Math.PI / 2);
    add(new THREE.CapsuleGeometry(0.11, 0.12, 8, 28), dark, 0, y - 0.01, z - 0.12);
    add(new THREE.TorusGeometry(0.112, 0.012, 12, 40), or, 0, y + 0.02, z - 0.12, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.2, 0.09, 0.2, 32, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xbfd3ea, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide }), 0, y + 0.27, z - 0.12);
    const white = new THREE.MeshStandardMaterial({ color: 0xf6f2e6, roughness: 0.7 });
    for (let i = 0; i < 22; i++) { const a = i * 2.4, r = 0.03 + (i % 5) * 0.026; add(new THREE.SphereGeometry(0.02, 14, 10), white, Math.cos(a) * r, y + 0.24 + (i % 4) * 0.03, z - 0.12 + Math.sin(a) * r); }
    add(new THREE.CylinderGeometry(0.018, 0.018, y - 0.1, 14), st, 0, (y - 0.1) / 2, z - 0.12);
    add(new THREE.CylinderGeometry(0.2, 0.23, 0.03, 32), dark, 0, 0.015, z - 0.12);
    this.machine.visible = false;
  }

  setQuality(q: Quality): void {
    this.quality = q; const p = PRESETS[q];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, p.dpr));
    this.table.setMirror(p.mirror); this.table.setColor(this.tableColor, p.aniso);
    this.arena.setQuality(p.crowdRows, p.beams, p.shadow);
    this.fx.setLight(p.beams); this.fx.amount = q === 'low' ? 0.55 : q === 'medium' ? 0.8 : 1;
    this.resize();
  }
  setTable(hex: string): void { this.tableColor = hex; this.table.setColor(hex, PRESETS[this.quality].aniso); }

  resize(): void {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    this.renderer.setSize(w, h, false); this.rig.resize(w, h); this.fx.setHeight(h * this.renderer.getPixelRatio()); this.post.configure(PRESETS[this.quality], w, h);
  }

  /** Arcade opponents are drawn larger, matching their larger hitting area. */
  setTheme(t: Theme, scale: number): void { this.arena.setTheme(t); this.them.group.scale.setScalar(t ? scale : 1); }

  showMachine(on: boolean): void { this.machine.visible = on; this.them.group.visible = !on; }

  showTargets(list: TargetSpot[]): void {
    this.targets.forEach((m, i) => {
      const t = list[i]; m.visible = !!t; if (!t) return;
      m.position.set(t.x, TABLE_H + 0.003, t.z); m.scale.setScalar(t.r * (1 + t.pop * 0.5));
      const mat = m.material as THREE.MeshBasicMaterial; mat.color.set(t.pop > 0 ? 0x6dff9a : t.points >= 3 ? 0xff5a3c : t.points === 2 ? 0xffb02e : 0x9fd0ff); mat.opacity = 0.85;
    });
  }

  render(dt: number, ball: V3, spin: V3, paddleX: number, t: number): void {
    this.rig.update(dt, ball, paddleX);
    this.ball.update(ball, spin, dt, this.rig.cam, t);
    this.arena.showScreen(this.rig.current !== 'play');
    this.table.update(dt); this.arena.update(dt); this.fx.update(dt);
    this.table.renderMirror(this.renderer, this.scene, this.rig.cam);
    this.post.render();
  }
}
