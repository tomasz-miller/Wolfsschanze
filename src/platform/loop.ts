import { DT, MAX_STEPS_PER_FRAME, createFixedStep } from '../core/fixedStep';
import type { Command } from '../sim/types';

/**
 * One-shot parts of a frame's command (turn, use, select) apply to the first
 * sim step only; extra sub-steps in the same frame keep movement and fire.
 */
export function splitFrameCommand(cmd: Command, stepIndex: number): Command {
  if (stepIndex === 0) return cmd;
  return { forward: cmd.forward, strafe: cmd.strafe, turn: 0, fire: cmd.fire, use: false };
}

export interface GameLoopOptions {
  /** Called every animation frame while running; returns this frame's command. */
  readCommand(): Command;
  step(cmd: Command): void;
  render(alpha: number, timeSec: number): void;
  isPaused(): boolean;
}

export interface GameLoop {
  start(): void;
  stop(): void;
}

export function createGameLoop(opts: GameLoopOptions): GameLoop {
  const fixed = createFixedStep(DT, MAX_STEPS_PER_FRAME);
  let rafId = 0;
  let running = false;
  let last = 0;
  let wasPaused = false;

  const frame = (nowMs: number): void => {
    if (!running) return;
    rafId = requestAnimationFrame(frame);
    const dt = Math.max(0, (nowMs - last) / 1000);
    last = nowMs;
    const paused = opts.isPaused();
    if (!paused) {
      // The first frame after a pause must not carry the paused wall time.
      const cmd = opts.readCommand();
      let i = 0;
      fixed.advance(wasPaused ? 0 : dt, () => opts.step(splitFrameCommand(cmd, i++)));
    }
    wasPaused = paused;
    opts.render(fixed.alpha(), nowMs / 1000);
  };

  return {
    start() {
      if (running) return;
      running = true;
      last = performance.now();
      wasPaused = false;
      rafId = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(rafId);
    },
  };
}
