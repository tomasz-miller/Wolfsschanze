import { describe, expect, it } from 'vitest';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { TACTICS_LOG_Y, drawTacticsLog } from '../../src/render/screens';
import type { DecisionLogEntry } from '../../src/tactics/log';
import type { DecisionRequest } from '../../src/tactics/state';

const GREY = 0xff808080;

/** The widest entry the format allows: long tick, latency and order, two members with goals. */
function wide(tick: number): DecisionLogEntry {
  return {
    tick: 9_999_000 + tick,
    squad: 99,
    latencyMs: 99_999,
    request: {} as DecisionRequest,
    probs: { squad: 99, order: { hold: 0.5, push: 0.5 }, aggression: [0.3, 0.3, 0.4] },
    chosen: 'raiseAlarm',
    vanilla: [
      { id: 99, state: 'runToAlarm', goal: { x: 63.5, y: 63.5 } },
      { id: 100, state: 'runToAlarm', goal: { x: 63.5, y: 63.5 } },
    ],
  };
}

function drawn(entries: readonly DecisionLogEntry[]): Uint32Array {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.out.fill(GREY);
  drawTacticsLog(fb, entries);
  return fb.out;
}

describe('drawTacticsLog', () => {
  it('draws only below the frame-time readout and inside the view rows', () => {
    expect(TACTICS_LOG_Y).toBeGreaterThanOrEqual(12);
    const out = drawn(Array.from({ length: 6 }, (_, i) => wide(i)));
    let inked = 0;
    let lowest = 0;
    out.forEach((v, i) => {
      if (v === GREY) return;
      const y = Math.floor(i / SCREEN_W);
      expect(y).toBeGreaterThanOrEqual(TACTICS_LOG_Y);
      expect(y).toBeLessThan(VIEW_H);
      lowest = Math.max(lowest, y);
      inked++;
    });
    expect(inked).toBeGreaterThan(0);
    // Six entries of three lines each reach well down the view.
    expect(lowest).toBeGreaterThan(VIEW_H - 20);
  });

  it('draws the last 6 entries only, and nothing without entries', () => {
    const eight = Array.from({ length: 8 }, (_, i) => wide(i));
    expect(drawn(eight)).toEqual(drawn(eight.slice(2)));
    expect(drawn([]).every((v) => v === GREY)).toBe(true);
  });
});
