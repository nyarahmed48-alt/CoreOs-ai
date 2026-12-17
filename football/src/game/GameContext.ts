import type { DifficultyId } from '../config/constants';
import type { AudioEngine } from '../engine/Audio';
import type { CameraMode, CameraRig } from '../engine/CameraRig';
import type { InputManager } from '../engine/Input';
import type { RenderPipeline } from '../engine/Renderer';
import type { ReplaySystem } from '../engine/Replay';
import type { BallDesignId } from '../entities/BallDesigns';
import type { Tactics } from '../ai/Formations';
import type { Hud } from '../ui/Hud';

export type DribbleAssist = 'off' | 'assisted' | 'locked';

export interface Assists {
  /** keep the ball close when sprinting (locked = glued to the feet) */
  dribble: DribbleAssist;
  /** CPU defenders tackle the human carrier less aggressively */
  cpuTackles: 'gentle' | 'normal';
  /** auto-aim + tighter shot accuracy */
  shot: boolean;
}

export interface Settings {
  assists: Assists;
  difficulty: DifficultyId;
  ball: BallDesignId;
  camera: CameraMode;
  quality: 'high' | 'medium';
  legend: boolean;
}

export interface PauseHandle {
  title: string;
  /** live tactics of the human team (edited in place), if any */
  tactics: Tactics | null;
  resume(): void;
  restart(): void;
  quit(): void;
  replay(): void;
}

/** Services shared by all modes (owned by Game). */
export interface GameContext {
  readonly pipeline: RenderPipeline;
  readonly input: InputManager;
  readonly audio: AudioEngine;
  readonly camera: CameraRig;
  readonly hud: Hud;
  readonly replay: ReplaySystem;
  readonly settings: Settings;
  readonly overlay: HTMLElement;
  toMenu(): void;
  openPause(handle: PauseHandle): void;
  closeOverlay(): void;
  /** fps from the loop (for the HUD) */
  readonly fps: number;
}
