import { describe, expect, it } from 'vitest';
import type { Sprite } from '../../src/art/paperdoll';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { drawLampGlows } from '../../src/render/lighting';
import type { FrameLight } from '../../src/render/lighting';
import type { Camera } from '../../src/render/raycast';
import { drawSprites } from '../../src/render/sprites';
import type { SpriteDraw } from '../../src/render/sprites';

/** Camera at the origin looking east; plane = (-dirY, dirX) * 0.66 as cameraFromPlayer builds it. */
const CAM: Camera = { pos: { x: 0, y: 0 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };
const BRIGHT = (): [number, number, number] => [1, 1, 1];
const MID = SCREEN_W / 2;
const HALF = VIEW_H / 2;

/** A lamp 6 tiles ahead at eye height: its core projects onto the screen centre (pixels 159..160 x 79..80). */
const LAMP: FrameLight = { x: 6, y: 0, z: 0.5, color: [1, 0.78, 0.5], intensity: 2.4, on: 1 };
const CORE: [number, number, number] = [0.6 + 0.6, 0.6 + 0.78 * 0.6, 0.6 + 0.5 * 0.6];

function block(index: number, w: number, h: number): Sprite {
  return { w, h, px: new Uint8Array(w * h).fill(index) };
}

/** Walls far behind everything (perpendicular distance 30). */
function freshFb() {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.depth.fill(30);
  return fb;
}

function rgbAt(fb: ReturnType<typeof freshFb>, x: number, y: number): [number, number, number] {
  const i = (y * fb.w + x) * 3;
  return [fb.rgb[i]!, fb.rgb[i + 1]!, fb.rgb[i + 2]!];
}

/** A guard-sized block 3 tiles ahead, between the camera and the lamp (covers columns ~133..186). */
const WIDE: SpriteDraw = { x: 3, y: 0, sprite: block(3, 8, 8), mirror: false, scale: 1 };
/** A narrow post 3 tiles ahead (columns 157..162): covers the lamp core but not the whole halo. */
const NARROW: SpriteDraw = { x: 3, y: 0, sprite: block(3, 1, 8), mirror: false, scale: 1 };

describe('lamp glow vs sprites', () => {
  it('drawSprites writes the perpendicular sprite depth per opaque pixel', () => {
    const fb = freshFb();
    drawSprites(fb, [NARROW], CAM, BRIGHT);
    expect(fb.spriteDepth[HALF * fb.w + MID]).toBeCloseTo(3, 6);
    expect(fb.spriteDepth[HALF * fb.w + MID + 10]).toBe(Infinity);
    expect(fb.spriteDepth[0]).toBe(Infinity);
  });

  it('lamp glow is hidden behind a sprite pixel', () => {
    const fb = freshFb();
    drawSprites(fb, [WIDE], CAM, BRIGHT);
    const before = Float32Array.from(fb.rgb);
    const spriteCol = rgbAt(fb, MID, HALF);
    expect(spriteCol[0]).toBeGreaterThan(0);

    drawLampGlows(fb, CAM, [LAMP]);

    // Core pixels keep the sprite colour, not the glow core colour.
    for (const [x, y] of [
      [MID - 1, HALF - 1],
      [MID, HALF - 1],
      [MID - 1, HALF],
      [MID, HALF],
    ] as const) {
      expect(rgbAt(fb, x, y)).toEqual(spriteCol);
      expect(rgbAt(fb, x, y)[0]).not.toBeCloseTo(CORE[0], 3);
    }
    // The whole glow lies inside the sprite: no pixel changed.
    expect(Array.from(fb.rgb)).toEqual(Array.from(before));
  });

  it('lamp glow still shows around a sprite', () => {
    const fb = freshFb();
    drawSprites(fb, [NARROW], CAM, BRIGHT);
    // First column right of centre that the sprite did not cover.
    let free = MID;
    while (rgbAt(fb, free, HALF)[0] > 0) free++;
    expect(free).toBeLessThan(MID + 5);
    const coreBefore = rgbAt(fb, MID, HALF);

    drawLampGlows(fb, CAM, [LAMP]);

    expect(rgbAt(fb, MID, HALF)).toEqual(coreBefore);
    expect(rgbAt(fb, free, HALF)[0]).toBeGreaterThan(0);
  });

  it('spriteDepth resets each frame', () => {
    const fb = freshFb();
    drawSprites(fb, [WIDE], CAM, BRIGHT);
    drawLampGlows(fb, CAM, [LAMP]);

    // Second frame: same walls, no sprites.
    fb.rgb.fill(0);
    fb.depth.fill(30);
    drawSprites(fb, [], CAM, BRIGHT);
    drawLampGlows(fb, CAM, [LAMP]);

    const c = rgbAt(fb, MID, HALF);
    expect(c[0]).toBeCloseTo(CORE[0], 5);
    expect(c[1]).toBeCloseTo(CORE[1], 5);
    expect(c[2]).toBeCloseTo(CORE[2], 5);
  });
});
