import { DT, MAX_STEPS_PER_FRAME, createFixedStep } from '../core/fixedStep';
import type { Command } from '../sim/types';

/**
 * One-shot parts of a frame's command (turn, use, firePressed, select, cycle) apply to the first
 * sim step only; extra sub-steps in the same frame keep movement (sneak included) and fire.
 */
export function splitFrameCommand(cmd: Command, stepIndex: number): Command {
  if (stepIndex === 0) return cmd;
  const sub: Command = { forward: cmd.forward, strafe: cmd.strafe, turn: 0, fire: cmd.fire, use: false };
  if (cmd.sneak) sub.sneak = true;
  return sub;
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

export interface LoopEnv {
  raf(cb: (nowMs: number) => void): number;
  caf(id: number): void;
  now(): number;
}

const DEFAULT_ENV: LoopEnv = {
  raf: (cb) => requestAnimationFrame(cb),
  caf: (id) => cancelAnimationFrame(id),
  now: () => performance.now(),
};

export function createGameLoop(opts: GameLoopOptions, env: LoopEnv = DEFAULT_ENV): GameLoop {
  const fixed = createFixedStep(DT, MAX_STEPS_PER_FRAME);
  let rafId = 0;
  let running = false;
  let last = 0;
  let wasPaused = false;

  const frame = (nowMs: number): void => {
    if (!running) return;
    rafId = env.raf(frame);
    const dt = Math.max(0, (nowMs - last) / 1000);
    last = nowMs;
    const paused = opts.isPaused();
    if (!paused) {
      // The first frame after a pause must not carry the paused wall time.
      // Consume input lazily: frames with zero sim steps leave it accumulating.
      let cmd: Command | undefined;
      let i = 0;
      fixed.advance(wasPaused ? 0 : dt, () => {
        cmd ??= opts.readCommand();
        opts.step(splitFrameCommand(cmd, i++));
      });
    }
    wasPaused = paused;
    opts.render(fixed.alpha(), nowMs / 1000);
  };

  return {
    start() {
      if (running) return;
      running = true;
      last = env.now();
      wasPaused = false;
      rafId = env.raf(frame);
    },
    stop() {
      running = false;
      env.caf(rafId);
    },
  };
}
