export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const MAX_STEPS_PER_FRAME = 5;

export interface FixedStep {
  /** Accumulates real time and runs `step` for each whole tick. Returns the number of steps run. */
  advance(realDtSec: number, step: () => void): number;
  /** Fraction of a tick left in the accumulator, in [0, 1). */
  alpha(): number;
}

export function createFixedStep(dt: number, maxSteps: number): FixedStep {
  let acc = 0;
  return {
    advance(realDtSec, step) {
      acc += realDtSec;
      let steps = 0;
      while (acc >= dt && steps < maxSteps) {
        step();
        acc -= dt;
        steps++;
      }
      // Hit the cap with time left over: drop it instead of spiralling.
      if (acc >= dt) acc = 0;
      return steps;
    },
    alpha() {
      return Math.max(0, acc / dt);
    },
  };
}
