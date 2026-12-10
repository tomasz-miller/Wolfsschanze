import { describe, expect, it } from 'vitest';
import { FLASH_INDICES, PALETTE } from '../../src/art/palette';
import { PORTRAIT_H, PORTRAIT_STAGES, PORTRAIT_W, buildPortrait, portraitFrame, portraitStage } from '../../src/art/portrait';

const ART = buildPortrait();
const ALL = [...ART.stages, ...ART.wince, ART.dead];

describe('portrait of the hero', () => {
  it('has a frame and a wince frame per damage stage, and a dead frame, all one size', () => {
    expect(PORTRAIT_STAGES).toBe(5);
    expect(ART.stages).toHaveLength(5);
    expect(ART.wince).toHaveLength(5);
    for (const s of ALL) {
      expect([s.w, s.h]).toEqual([PORTRAIT_W, PORTRAIT_H]);
      expect(s.px.length).toBe(PORTRAIT_W * PORTRAIT_H);
    }
    expect(new Set(ALL.map((s) => s.px.join())).size).toBe(11);
  });

  it('uses only palette colours, none of the muzzle flash ones, within 48 colours', () => {
    expect(PALETTE.length).toBeLessThanOrEqual(48);
    for (const s of ALL) {
      for (const p of s.px) {
        expect(p).toBeLessThan(PALETTE.length);
        expect(FLASH_INDICES).not.toContain(p);
      }
    }
  });

  it('picks the stage from health: 100-80, 79-60, 59-40, 39-20, 19-1', () => {
    const stages = [100, 80, 79, 60, 59, 40, 39, 20, 19, 1].map(portraitStage);
    expect(stages).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(portraitStage(250)).toBe(0);
    expect(portraitStage(0.4)).toBe(4);
  });

  it('picks the frame: dead at 0 health whatever else, wince over the stage while alive', () => {
    expect(portraitFrame(ART, 100, false)).toBe(ART.stages[0]);
    expect(portraitFrame(ART, 45, false)).toBe(ART.stages[2]);
    expect(portraitFrame(ART, 45, true)).toBe(ART.wince[2]);
    expect(portraitFrame(ART, 0, false)).toBe(ART.dead);
    expect(portraitFrame(ART, 0, true)).toBe(ART.dead);
  });

  it('bleeds more at every stage', () => {
    const blood = (px: Uint8Array): number => px.filter((p) => PALETTE[p] === PALETTE[26] || PALETTE[p] === PALETTE[34]).length;
    const counts = ART.stages.map((s) => blood(s.px));
    expect(counts[0]).toBe(0);
    for (let i = 1; i < counts.length; i++) expect(counts[i]!, `stage ${i}`).toBeGreaterThan(counts[i - 1]!);
  });
});
