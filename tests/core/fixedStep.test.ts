import { describe, expect, it } from 'vitest';
import { DT, MAX_STEPS_PER_FRAME, TICK_RATE, createFixedStep } from '../../src/core/fixedStep';

describe('fixedStep', () => {
  it('exports 60 Hz constants', () => {
    expect(TICK_RATE).toBe(60);
    expect(DT).toBe(1 / 60);
    expect(MAX_STEPS_PER_FRAME).toBe(5);
  });

  it('advance(0.05) at dt=1/60 runs 3 steps and alpha is ~0', () => {
    const fs = createFixedStep(1 / 60, 5);
    let calls = 0;
    const n = fs.advance(0.05, () => calls++);
    expect(n).toBe(3);
    expect(calls).toBe(3);
    expect(fs.alpha()).toBeCloseTo(0, 5);
  });

  it('clamps steps after long pause', () => {
    const fs = createFixedStep(1 / 60, 5);
    let calls = 0;
    const n = fs.advance(10, () => calls++);
    expect(n).toBeLessThanOrEqual(5);
    expect(calls).toBe(n);
    // leftover time is dropped, not carried over
    expect(fs.advance(0, () => calls++)).toBe(0);
    expect(fs.alpha()).toBeLessThan(1);
  });

  it('carries remainder between frames', () => {
    const fs = createFixedStep(1 / 60, 5);
    expect(fs.advance(0.01, () => {})).toBe(0);
    expect(fs.alpha()).toBeCloseTo(0.6, 5);
    expect(fs.advance(0.01, () => {})).toBe(1);
  });
});
