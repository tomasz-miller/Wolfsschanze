import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import {
  GAZE_AHEAD_MAX_SEC,
  GAZE_AHEAD_MIN_SEC,
  GAZE_GLANCE_MAX_SEC,
  GAZE_GLANCE_MIN_SEC,
  HUD_PORTRAIT,
  drawHud,
  portraitGaze,
} from '../../src/render/hud';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const HZ = 60;
const STEP = 1 / HZ;
/** A sampled run can be one sample off its true length at either end. */
const SLACK = STEP + 1e-9;

interface Run {
  gaze: number;
  /** Seconds, from the sample count. */
  len: number;
  start: number;
}

/** Runs of equal gaze over `sec` seconds sampled at 60 Hz. */
function runs(sec: number, from = 0): Run[] {
  const out: Run[] = [];
  const n = Math.round(sec * HZ);
  for (let i = 0; i < n; i++) {
    const t = from + i * STEP;
    const g = portraitGaze(t);
    const last = out[out.length - 1];
    if (last && last.gaze === g) last.len += STEP;
    else out.push({ gaze: g, len: STEP, start: t });
  }
  return out;
}

describe('portraitGaze', () => {
  it('uses the agreed timing', () => {
    expect([GAZE_AHEAD_MIN_SEC, GAZE_AHEAD_MAX_SEC]).toEqual([1.5, 3.0]);
    expect([GAZE_GLANCE_MIN_SEC, GAZE_GLANCE_MAX_SEC]).toEqual([0.4, 0.8]);
  });

  it('looks ahead at t = 0 and for the first 1.5 s', () => {
    expect(portraitGaze(0)).toBe(0);
    expect(portraitGaze(GAZE_AHEAD_MIN_SEC - 0.01)).toBe(0);
  });

  it('is a pure function of the time, and ahead for a time that is no time', () => {
    for (const t of [0.3, 7.77, 59.2, 1234.5]) expect(portraitGaze(t)).toBe(portraitGaze(t));
    for (const t of [-1, NaN, Infinity, -Infinity]) expect(portraitGaze(t)).toBe(0);
  });

  it('looks left, ahead and right over a minute', () => {
    const seen = new Set(runs(60).map((r) => r.gaze));
    expect([...seen].sort()).toEqual([-1, 0, 1]);
  });

  it('looks ahead at least 70% of a minute', () => {
    const ahead = runs(60).filter((r) => r.gaze === 0).reduce((s, r) => s + r.len, 0);
    expect(ahead / 60).toBeGreaterThanOrEqual(0.7);
  });

  it('holds every glance for 0.4 to 0.8 s', () => {
    // Ten minutes, so the schedule is seen whole; the last run may be cut short by the end of the sampling.
    const all = runs(600).slice(0, -1);
    const glances = all.filter((r) => r.gaze !== 0);
    expect(glances.length).toBeGreaterThan(100);
    for (const r of glances) {
      expect(r.len, `glance at ${r.start}`).toBeGreaterThanOrEqual(GAZE_GLANCE_MIN_SEC - SLACK);
      expect(r.len, `glance at ${r.start}`).toBeLessThanOrEqual(GAZE_GLANCE_MAX_SEC + SLACK);
    }
  });

  it('looks ahead 1.5 to 3.0 s after every glance or double glance', () => {
    const all = runs(600).slice(0, -1);
    for (const r of all.filter((x) => x.gaze === 0)) {
      expect(r.len, `ahead at ${r.start}`).toBeGreaterThanOrEqual(GAZE_AHEAD_MIN_SEC - SLACK);
      expect(r.len, `ahead at ${r.start}`).toBeLessThanOrEqual(GAZE_AHEAD_MAX_SEC + SLACK);
    }
    // Never more than two glances in a row, and a double is left then right or right then left.
    for (let i = 2; i < all.length; i++) {
      const [a, b, c] = [all[i - 2]!, all[i - 1]!, all[i]!];
      expect(a.gaze !== 0 && b.gaze !== 0 && c.gaze !== 0, `three glances at ${a.start}`).toBe(false);
      if (b.gaze !== 0 && c.gaze !== 0) expect(c.gaze).toBe(-b.gaze);
    }
  });

  it('glances to both sides about as often', () => {
    const glances = runs(600).filter((r) => r.gaze !== 0);
    const left = glances.filter((r) => r.gaze === -1).length;
    expect(left / glances.length).toBeGreaterThan(0.3);
    expect(left / glances.length).toBeLessThan(0.7);
  });
});

describe('drawHud gaze', () => {
  const level = parseLevel(TEST_LEVEL);
  const frame = (health: number, wince: boolean, gaze?: -1 | 0 | 1): Uint32Array => {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    const p = { ...createWorld(level, 1, DEFAULT_LOADOUT).player, health };
    if (gaze === undefined) drawHud(fb, p, wince);
    else drawHud(fb, p, wince, gaze);
    return fb.out;
  };
  const changed = (a: Uint32Array, b: Uint32Array): [number, number][] => {
    const out: [number, number][] = [];
    a.forEach((v, i) => {
      if (v !== b[i]) out.push([i % SCREEN_W, Math.floor(i / SCREEN_W)]);
    });
    return out;
  };

  it('draws today\'s bar with gaze 0', () => {
    for (const h of [100, 70, 50, 10, 0]) expect(changed(frame(h, false, 0), frame(h, false))).toEqual([]);
  });

  it('turns the head inside the portrait\'s slot at stages 0 and 1, left and right differently', () => {
    const { x: px, y: py, w, h } = HUD_PORTRAIT;
    for (const health of [100, 70]) {
      for (const g of [-1, 1] as const) {
        const d = changed(frame(health, false, g), frame(health, false));
        expect(d.length, `${health} gaze ${g}`).toBeGreaterThan(30);
        for (const [x, y] of d) expect(x >= px && x < px + w && y >= py && y < py + h, `${x},${y}`).toBe(true);
      }
      expect(changed(frame(health, false, -1), frame(health, false, 1)).length).toBeGreaterThan(60);
    }
  });

  it('ignores the gaze when hurt, wincing or dead', () => {
    for (const g of [-1, 1] as const) {
      for (const h of [59, 30, 10, 0]) expect(changed(frame(h, false, g), frame(h, false)), `${h}`).toEqual([]);
      for (const h of [100, 70]) expect(changed(frame(h, true, g), frame(h, true)), `wince ${h}`).toEqual([]);
    }
  });
});
