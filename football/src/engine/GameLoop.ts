import { PHYS } from '../config/constants';

/**
 * Fixed-timestep loop: simulation ticks at PHYS.TICK_HZ (120 Hz) regardless of
 * display refresh; rendering runs every animation frame with an interpolation
 * alpha so motion stays smooth at 60/120/144 Hz.
 */
export class GameLoop {
  readonly dt = PHYS.DT;
  timeScale = 1;
  simTime = 0;
  fps = 60;
  private acc = 0;
  private last = -1;
  private running = false;
  private rafId = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor(
    private readonly fixedUpdate: (dt: number) => void,
    private readonly render: (alpha: number, frameDt: number) => void,
    private readonly maxStepsPerFrame = 10,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = -1;
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private frame = (t: number): void => {
    if (!this.running) return;
    if (this.last < 0) this.last = t;
    const frameDt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;

    this.fpsAcc += frameDt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }

    this.acc += frameDt * this.timeScale;
    let steps = 0;
    while (this.acc >= this.dt && steps < this.maxStepsPerFrame) {
      this.fixedUpdate(this.dt);
      this.simTime += this.dt;
      this.acc -= this.dt;
      steps++;
    }
    if (steps >= this.maxStepsPerFrame) this.acc = 0;
    this.render(this.acc / this.dt, frameDt);
    this.rafId = requestAnimationFrame(this.frame);
  };
}
