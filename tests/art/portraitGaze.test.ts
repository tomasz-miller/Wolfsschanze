import { describe, expect, it } from 'vitest';
import { C } from '../../src/art/palette';
import {
  GAZE_MAX_STAGE,
  PORTRAIT_FEATURES,
  PORTRAIT_H,
  PORTRAIT_STAGES,
  PORTRAIT_W,
  buildPortrait,
  portraitFrame,
} from '../../src/art/portrait';
import type { Gaze } from '../../src/art/portrait';
import type { Sprite } from '../../src/art/paperdoll';
import { VIEW_H } from '../../src/render/framebuffer';
import { HUD_PORTRAIT } from '../../src/render/hud';

const ART = buildPortrait();
/** Health in the middle of each stage, 0 to 4. */
const HEALTH = [90, 70, 50, 30, 10];
const { eyeY, eyeRows, eyes, mouthY, headRows } = PORTRAIT_FEATURES;
const SIDES = [-1, 1] as const;
const SKIN: number[] = [C.skinLight, C.skin, C.skinShadow, C.skinDeep, C.stubble];
const CLOTHES: number[] = [C.leatherDark, C.belt, C.beltLight, C.smock, C.smockDark];
const BLOOD: number[] = [C.crimson, C.blood];

const at = (s: Sprite, x: number, y: number): number => s.px[y * PORTRAIT_W + x]!;
const row = (s: Sprite, y: number): number[] => Array.from({ length: PORTRAIT_W }, (_, x) => at(s, x, y));
const turned = (stage: number, g: -1 | 1): Sprite => (g < 0 ? ART.gazeLeft : ART.gazeRight)[stage]!;
/** The three pixels of each eye, his right eye (screen-left) first, in a frame turned by `g`. */
const eyePx = (s: Sprite, g: Gaze): number[][] => eyes.map(([x0, x1]) => row(s, eyeY).slice(x0 + g, x1 + g + 1));
const count = (s: Sprite, set: readonly number[], y0 = 0, y1 = PORTRAIT_H): number => {
  let n = 0;
  for (let y = y0; y < y1; y++) for (const v of row(s, y)) if (set.includes(v)) n++;
  return n;
};
/** Pixels that differ, as [x, y]. */
function diff(a: Sprite, b: Sprite): [number, number][] {
  const out: [number, number][] = [];
  a.px.forEach((v, i) => {
    if (v !== b.px[i]) out.push([i % PORTRAIT_W, Math.floor(i / PORTRAIT_W)]);
  });
  return out;
}
/** Where the dark line of the mouth starts and ends in a clean frame. */
function mouth(s: Sprite): [number, number] {
  const xs = row(s, mouthY).flatMap((v, x) => (v === C.skinDeep || v === C.eye ? [x] : []));
  const inner = xs.filter((x) => x > 4 && x < PORTRAIT_W - 5);
  return [Math.min(...inner), Math.max(...inner)];
}

describe('portrait close-up', () => {
  it('is at most 22 wide and 23 high, under the bar\'s top line and left of the first separator', () => {
    expect(PORTRAIT_W).toBeLessThanOrEqual(22);
    expect(PORTRAIT_H).toBe(23);
    expect(HUD_PORTRAIT).toEqual({ x: 4, y: VIEW_H + 1, w: PORTRAIT_W, h: PORTRAIT_H });
    expect(HUD_PORTRAIT.x + HUD_PORTRAIT.w).toBeLessThan(28);
  });

  it('fills the frame with the head: hair from the first rows, a face 14 px wide between the ears, clothes only at the bottom', () => {
    const face = ART.stages[0]!;
    expect(count(face, [C.woodDark, C.wood, C.hairLight], 0, 2)).toBeGreaterThan(8);
    // The outline at the eye row is the ears; the face between them is 14 px of skin and eyes, 16 with the ears.
    const opaque = row(face, eyeY).flatMap((v, x) => (v !== 0 ? [x] : []));
    const [earL, earR] = [Math.min(...opaque), Math.max(...opaque)];
    expect(SKIN).toContain(at(face, earL, eyeY));
    expect(SKIN).toContain(at(face, earR, eyeY));
    const between = row(face, eyeY).slice(earL + 1, earR);
    for (const v of between) expect(SKIN.includes(v) || v === C.metalLight || v === C.eye).toBe(true);
    expect(between).toHaveLength(14);
    expect(earR - earL + 1).toBe(16);
    // In the brow row above there are no ears: hair outline, then the same 14 px of face.
    expect(row(face, eyeY - 1).filter((v) => SKIN.includes(v) || v === C.woodDark).length).toBe(16);
    expect(at(face, earL, eyeY - 1)).toBe(C.woodDark);
    expect(at(face, earR, eyeY - 1)).toBe(C.woodDark);
    for (const s of [...ART.stages, ...ART.wince, ART.dead, ...ART.gazeLeft, ...ART.gazeRight]) {
      expect(count(s, CLOTHES, 0, PORTRAIT_H - 4)).toBe(0);
      expect(count(s, CLOTHES, PORTRAIT_H - 2)).toBeGreaterThan(10);
    }
  });

  it('has eyes three pixels wide: white, iris, white when he looks ahead', () => {
    for (const [x0, x1] of eyes) expect(x1 - x0 + 1).toBeGreaterThanOrEqual(3);
    for (const stage of [0, 1]) {
      for (const eye of eyePx(ART.stages[stage]!, 0)) expect(eye).toEqual([C.metalLight, C.eye, C.metalLight]);
    }
  });

  it('has brows right over both eyes', () => {
    for (const [x0, x1] of eyes) {
      for (let x = x0; x <= x1; x++) expect(at(ART.stages[0]!, x, eyeY - 1)).toBe(C.woodDark);
    }
  });

  it('has eyes two rows high, the iris over the whole height', () => {
    expect(eyeRows).toBe(2);
    for (const g of [-1, 0, 1] as const) {
      const s = g === 0 ? ART.stages[0]! : turned(0, g);
      const top = eyePx(s, g);
      const bottom = eyes.map(([x0, x1]) => row(s, eyeY + 1).slice(x0 + g, x1 + g + 1));
      expect(bottom, `gaze ${g}`).toEqual(top);
      for (const eye of top) {
        expect(eye).toHaveLength(3);
        expect(eye).toContain(C.eye);
        expect(eye).toContain(C.metalLight);
      }
    }
  });
});

describe('portrait glances', () => {
  it('glances only at full or nearly full health, but has a turned frame for every stage', () => {
    expect(GAZE_MAX_STAGE).toBe(1);
    expect(ART.gazeLeft).toHaveLength(PORTRAIT_STAGES);
    expect(ART.gazeRight).toHaveLength(PORTRAIT_STAGES);
    const all = [...ART.stages, ...ART.wince, ART.dead, ...ART.gazeLeft, ...ART.gazeRight];
    expect(new Set(all.map((s) => s.px.join())).size).toBe(21);
  });

  it('returns the ahead frames with gaze 0 or none', () => {
    HEALTH.forEach((h, s) => {
      expect(portraitFrame(ART, h, false)).toBe(ART.stages[s]);
      expect(portraitFrame(ART, h, false, 0)).toBe(ART.stages[s]);
      expect(portraitFrame(ART, h, true, 0)).toBe(ART.wince[s]);
    });
    expect(portraitFrame(ART, 0, false, 0)).toBe(ART.dead);
  });

  it('returns the turned frames at stages 0 and 1', () => {
    for (const [h, s] of [[90, 0], [70, 1]] as const) {
      expect(portraitFrame(ART, h, false, -1)).toBe(ART.gazeLeft[s]);
      expect(portraitFrame(ART, h, false, 1)).toBe(ART.gazeRight[s]);
    }
  });

  it('never glances at stage 2 and below, while wincing or dead', () => {
    for (const g of SIDES) {
      for (const h of [50, 30, 10]) expect(portraitFrame(ART, h, false, g), `${h}`).toBe(portraitFrame(ART, h, false));
      for (const h of HEALTH) expect(portraitFrame(ART, h, true, g), `wince ${h}`).toBe(portraitFrame(ART, h, true));
      expect(portraitFrame(ART, 0, false, g)).toBe(ART.dead);
      expect(portraitFrame(ART, 0, true, g)).toBe(ART.dead);
    }
  });

  it('puts both irises on the side he looks to, the eyes moved with the face: no squint', () => {
    for (const stage of [0, 1]) {
      const [l0, l1] = eyePx(turned(stage, -1), -1);
      expect(l0).toEqual([C.eye, C.eye, C.metalLight]);
      expect(l1).toEqual(l0);
      const [r0, r1] = eyePx(turned(stage, 1), 1);
      expect(r0).toEqual([C.metalLight, C.eye, C.eye]);
      expect(r1).toEqual(r0);
    }
  });

  it('turns the head, not just the eyes: brows, nose and mouth move a pixel that way', () => {
    const ahead = ART.stages[0]!;
    for (const g of SIDES) {
      const t = turned(0, g);
      const d = diff(t, ahead);
      const rows = new Set(d.map(([, y]) => y));
      expect(d.filter(([, y]) => y < eyeY || y >= eyeY + eyeRows).length, `gaze ${g}`).toBeGreaterThan(30);
      for (let y = eyeY - 1; y <= mouthY; y++) expect(rows.has(y), `gaze ${g} row ${y}`).toBe(true);
      expect(mouth(t)).toEqual(mouth(ahead).map((x) => x + g));
      // The brow over each eye is one pixel that way too.
      const brow = (s: Sprite): number[] => row(s, eyeY - 1).flatMap((v, x) => (v === C.woodDark ? [x] : []));
      expect(brow(t).filter((x) => x > 3 && x < PORTRAIT_W - 4)).toEqual(
        brow(ahead).filter((x) => x > 3 && x < PORTRAIT_W - 4).map((x) => x + g),
      );
      // The body does not turn.
      for (const [, y] of d) expect(headRows).toBeGreaterThan(y);
    }
    expect(diff(turned(0, -1), turned(0, 1)).length).toBeGreaterThan(60);
  });

  it('changes the outline of the head, left and right being mirror images in shape', () => {
    const mask = (s: Sprite, y: number): string => row(s, y).map((v) => (v === 0 ? '.' : '#')).join('');
    const mirror = (m: string): string => [...m].reverse().join('');
    let changed = 0;
    for (let y = 0; y < PORTRAIT_H; y++) {
      expect(mask(ART.stages[0]!, y), `ahead row ${y}`).toBe(mirror(mask(ART.stages[0]!, y)));
      expect(mask(turned(0, -1), y), `row ${y}`).toBe(mirror(mask(turned(0, 1), y)));
      if (mask(turned(0, -1), y) !== mask(ART.stages[0]!, y)) changed++;
    }
    expect(changed).toBeGreaterThanOrEqual(2);
  });

  it('keeps every wound in the turned frames, on the same feature', () => {
    for (let stage = 0; stage < PORTRAIT_STAGES; stage++) {
      const ahead = ART.stages[stage]!;
      for (const g of SIDES) {
        const t = turned(stage, g);
        expect(count(t, BLOOD), `stage ${stage} gaze ${g}`).toBe(count(ahead, BLOOD));
        expect(count(t, [C.bruise])).toBe(count(ahead, [C.bruise]));
        // Every drop of blood on the head is one pixel that way.
        for (let y = 0; y < headRows; y++) {
          for (let x = 0; x < PORTRAIT_W; x++) {
            if (BLOOD.includes(at(ahead, x, y))) expect(at(t, x + g, y), `stage ${stage} gaze ${g} at ${x},${y}`).toBe(at(ahead, x, y));
          }
        }
      }
    }
    expect(count(ART.gazeLeft[1]!, BLOOD)).toBeGreaterThan(0);
  });
});
