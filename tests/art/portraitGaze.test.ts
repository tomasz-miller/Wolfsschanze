import { describe, expect, it } from 'vitest';
import { C } from '../../src/art/palette';
import { GAZE_MAX_STAGE, PORTRAIT_STAGES, PORTRAIT_W, buildPortrait, portraitFrame } from '../../src/art/portrait';
import type { Sprite } from '../../src/art/paperdoll';

const ART = buildPortrait();
/** Health in the middle of each stage, 0 to 4. */
const HEALTH = [90, 70, 50, 30, 10];
/** The eye pixels in row 8: his right eye at x 6, 7 and his left at x 12, 13. */
const EYE_Y = 8;
const EYES = [6, 7, 12, 13];

const eyes = (s: Sprite): number[] => EYES.map((x) => s.px[EYE_Y * PORTRAIT_W + x]!);
function diff(a: Sprite, b: Sprite): number[] {
  const out: number[] = [];
  a.px.forEach((v, i) => {
    if (v !== b.px[i]) out.push(i);
  });
  return out;
}

describe('portrait glances', () => {
  it('glances only at full or nearly full health: stages 0 and 1', () => {
    expect(GAZE_MAX_STAGE).toBe(1);
    expect(PORTRAIT_STAGES).toBeGreaterThan(GAZE_MAX_STAGE + 1);
  });

  it('returns today\'s frames with gaze 0 or none', () => {
    HEALTH.forEach((h, s) => {
      expect(portraitFrame(ART, h, false)).toBe(ART.stages[s]);
      expect(portraitFrame(ART, h, false, 0)).toBe(ART.stages[s]);
      expect(portraitFrame(ART, h, true, 0)).toBe(ART.wince[s]);
    });
    expect(portraitFrame(ART, 0, false, 0)).toBe(ART.dead);
  });

  it('looks ahead with the irises inside, left and right with both on that side', () => {
    const [i, w] = [C.eye, C.metalLight];
    for (const h of [90, 70]) {
      expect(eyes(portraitFrame(ART, h, false, 0)), `${h} ahead`).toEqual([w, i, i, w]);
      expect(eyes(portraitFrame(ART, h, false, -1)), `${h} left`).toEqual([i, w, i, w]);
      expect(eyes(portraitFrame(ART, h, false, 1)), `${h} right`).toEqual([w, i, w, i]);
    }
  });

  it('differs from the ahead frame only in the eye pixels, so the stage 1 scratch stays', () => {
    const eyeIndex = EYES.map((x) => EYE_Y * PORTRAIT_W + x);
    for (const h of [90, 70]) {
      const ahead = portraitFrame(ART, h, false, 0);
      for (const g of [-1, 1] as const) {
        const d = diff(portraitFrame(ART, h, false, g), ahead);
        expect(d.length, `${h} gaze ${g}`).toBeGreaterThan(0);
        for (const i of d) expect(eyeIndex, `${h} gaze ${g}`).toContain(i);
      }
      expect(diff(portraitFrame(ART, h, false, -1), portraitFrame(ART, h, false, 1)).length).toBe(4);
    }
    expect(diff(portraitFrame(ART, 70, false, -1), portraitFrame(ART, 90, false, -1)).length).toBe(3);
  });

  it('never glances at stage 2 and below, while wincing or dead', () => {
    for (const g of [-1, 1] as const) {
      for (const h of [50, 30, 10]) expect(portraitFrame(ART, h, false, g), `${h}`).toBe(portraitFrame(ART, h, false));
      for (const h of HEALTH) expect(portraitFrame(ART, h, true, g), `wince ${h}`).toBe(portraitFrame(ART, h, true));
      expect(portraitFrame(ART, 0, false, g)).toBe(ART.dead);
      expect(portraitFrame(ART, 0, true, g)).toBe(ART.dead);
    }
  });
});
