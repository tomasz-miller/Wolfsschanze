import { describe, expect, it } from 'vitest';
import { buildGuard } from '../../src/art/guard';
import { PALETTE } from '../../src/art/palette';
import type { Sprite } from '../../src/art/paperdoll';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { NOIR } from '../../src/render/lighting';
import type { Camera } from '../../src/render/raycast';
import { drawSprites, pickView } from '../../src/render/sprites';
import type { SpriteDraw } from '../../src/render/sprites';

/** Camera at the origin looking east; plane = (-dirY, dirX) * 0.66 as cameraFromPlayer builds it. */
const CAM: Camera = { pos: { x: 0, y: 0 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };
const BRIGHT = (): [number, number, number] => [1, 1, 1];
const DARK = (): [number, number, number] => [0, 0, 0];
const MID = SCREEN_W / 2;
const HALF = VIEW_H / 2;

/** A solid square sprite of one palette index. */
function block(index: number, w = 8, h = 8): Sprite {
  return { w, h, px: new Uint8Array(w * h).fill(index) };
}

function freshFb(depth: number) {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.depth.fill(depth);
  return fb;
}

function rgbAt(fb: ReturnType<typeof freshFb>, x: number, y: number): [number, number, number] {
  const i = (y * fb.w + x) * 3;
  return [fb.rgb[i]!, fb.rgb[i + 1]!, fb.rgb[i + 2]!];
}

describe('pickView', () => {
  it('pickView back when enemy faces away', () => {
    // Camera at (0,0), enemy at (5,0) facing east (away from the camera).
    expect(pickView(0, Math.PI)).toEqual({ view: 'back', mirror: false });
  });

  it('pickView front when enemy faces the camera', () => {
    expect(pickView(Math.PI, Math.PI)).toEqual({ view: 'front', mirror: false });
    // Just inside the 45 degree boundary.
    expect(pickView(Math.PI + 0.7, Math.PI).view).toBe('front');
  });

  it('pickView side and mirror', () => {
    // Camera at (0,0) facing east, enemy at (5,0): the camera sees the enemy from the west (toCamera = PI).
    // Facing south = screen-right: the side sprite is drawn as is.
    expect(pickView(Math.PI / 2, Math.PI)).toEqual({ view: 'side', mirror: false });
    // Facing north = screen-left: mirrored.
    expect(pickView(-Math.PI / 2, Math.PI)).toEqual({ view: 'side', mirror: true });
  });

  it('pickView boundaries are 45 and 135 degrees and angles wrap', () => {
    expect(pickView(0, Math.PI / 4).view).toBe('front');
    expect(pickView(0, Math.PI / 4 + 0.01).view).toBe('side');
    expect(pickView(0, -(Math.PI / 4) - 0.01).view).toBe('side');
    expect(pickView(0, (3 * Math.PI) / 4 - 0.01).view).toBe('side');
    expect(pickView(0, (3 * Math.PI) / 4).view).toBe('back');
    expect(pickView(0, 2 * Math.PI + 0.1).view).toBe('front');
    expect(pickView(-Math.PI, 0).view).toBe('back');
  });
});

describe('drawSprites', () => {
  it('sprite hidden behind wall column', () => {
    const item: SpriteDraw = { x: 3, y: 0, sprite: block(3), mirror: false, scale: 1 };
    const open = freshFb(10);
    drawSprites(open, [item], CAM, BRIGHT);
    expect(rgbAt(open, MID, HALF)[0]).toBeGreaterThan(0);

    // A wall column nearer than the sprite (perpendicular distance 2 < 3) hides it; neighbours stay visible.
    const walled = freshFb(10);
    walled.depth[MID] = 2;
    drawSprites(walled, [item], CAM, BRIGHT);
    expect(rgbAt(walled, MID, HALF)).toEqual([0, 0, 0]);
    expect(rgbAt(walled, MID + 4, HALF)[0]).toBeGreaterThan(0);
  });

  it('sprite min brightness in darkness', () => {
    const idx = 18; // a light metal tone
    const fb = freshFb(10);
    drawSprites(fb, [{ x: 3, y: 0, sprite: block(idx), mirror: false, scale: 1 }], CAM, DARK);
    const [r, g, b] = rgbAt(fb, MID, HALF);
    const c = PALETTE[idx]!;
    expect(r).toBeCloseTo((c[0] / 255) * NOIR.minSprite, 5);
    expect(g).toBeCloseTo((c[1] / 255) * NOIR.minSprite, 5);
    expect(b).toBeCloseTo((c[2] / 255) * NOIR.minSprite, 5);
  });

  it('fullbright sprites ignore the light', () => {
    const idx = 18;
    const fb = freshFb(10);
    drawSprites(fb, [{ x: 3, y: 0, sprite: block(idx), mirror: false, scale: 1, fullbright: true }], CAM, DARK);
    expect(rgbAt(fb, MID, HALF)[0]).toBeCloseTo(PALETTE[idx]![0] / 255, 5);
  });

  it('sprite pixels write pixDist for fog', () => {
    const fb = freshFb(10);
    drawSprites(fb, [{ x: 3, y: 0, sprite: block(3), mirror: false, scale: 1 }], CAM, BRIGHT);
    const d = fb.pixDist[HALF * fb.w + MID]!;
    expect(d).toBeGreaterThan(2.99);
    expect(d).toBeLessThan(3.05);
    // Off-centre columns use the euclidean distance along their ray (longer than the perpendicular 3).
    const edge = fb.pixDist[HALF * fb.w + MID + 18]!;
    expect(edge).toBeGreaterThan(d);
  });

  it('transparent pixels leave the framebuffer untouched', () => {
    const fb = freshFb(10);
    drawSprites(fb, [{ x: 3, y: 0, sprite: block(0), mirror: false, scale: 1 }], CAM, BRIGHT);
    expect(fb.rgb.every((v) => v === 0)).toBe(true);
    expect(fb.pixDist.every((v) => v === 0)).toBe(true);
  });

  it('nearer sprites cover farther ones regardless of list order', () => {
    const far: SpriteDraw = { x: 6, y: 0, sprite: block(3, 16, 16), mirror: false, scale: 1 };
    const near: SpriteDraw = { x: 2, y: 0, sprite: block(14, 4, 4), mirror: false, scale: 1 };
    const a = freshFb(10);
    drawSprites(a, [far, near], CAM, BRIGHT);
    const b = freshFb(10);
    drawSprites(b, [near, far], CAM, BRIGHT);
    expect(rgbAt(a, MID, HALF)).toEqual(rgbAt(b, MID, HALF));
    expect(rgbAt(a, MID, HALF)[0]).toBeCloseTo(PALETTE[14]![0] / 255, 5);
  });

  it('sprites behind the camera are skipped', () => {
    const fb = freshFb(10);
    drawSprites(fb, [{ x: -3, y: 0, sprite: block(3), mirror: false, scale: 1 }], CAM, BRIGHT);
    expect(fb.rgb.every((v) => v === 0)).toBe(true);
  });

  it('mirror flips the sprite horizontally', () => {
    const px = new Uint8Array(8 * 8);
    for (let y = 0; y < 8; y++) px[y * 8] = 3; // left column only
    const sprite: Sprite = { w: 8, h: 8, px };
    const plain = freshFb(10);
    drawSprites(plain, [{ x: 3, y: 0, sprite, mirror: false, scale: 1 }], CAM, BRIGHT);
    const flipped = freshFb(10);
    drawSprites(flipped, [{ x: 3, y: 0, sprite, mirror: true, scale: 1 }], CAM, BRIGHT);
    const row = (fb: ReturnType<typeof freshFb>) => {
      const xs: number[] = [];
      for (let x = 0; x < fb.w; x++) if (rgbAt(fb, x, HALF)[0] > 0) xs.push(x);
      return xs;
    };
    const p = row(plain);
    const f = row(flipped);
    expect(p.length).toBeGreaterThan(0);
    expect(Math.max(...p)).toBeLessThan(MID);
    expect(Math.min(...f)).toBeGreaterThanOrEqual(MID - 1);
  });

  it('guard feet sit on the floor line', () => {
    const guard = buildGuard();
    const stand = guard.views.front[0]!;
    let lowest = -1;
    for (let y = 0; y < stand.h; y++) for (let x = 0; x < stand.w; x++) if (stand.px[y * stand.w + x] !== 0) lowest = y;
    expect(lowest).toBe(stand.h - 1);
    for (const d of [2, 4, 7]) {
      const fb = freshFb(100);
      drawSprites(fb, [{ x: d, y: 0, sprite: stand, mirror: false, scale: 0.9 }], CAM, BRIGHT);
      let row = -1;
      for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < fb.w; x++) if (fb.pixDist[y * fb.w + x]! > 0) row = Math.max(row, y);
      // Same projection as walls: the floor meets a wall at this distance on row wallEnd.
      const lineH = VIEW_H / d;
      const wallEnd = Math.ceil(HALF + lineH / 2 - 0.5) - 1;
      expect(Math.abs(row - wallEnd)).toBeLessThanOrEqual(1);
    }
  });
});
