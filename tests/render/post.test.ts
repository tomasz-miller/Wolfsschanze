import { describe, expect, it } from 'vitest';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { postProcess } from '../../src/render/post';
import { cameraFromPlayer, castRay, drawWorldGeometry, unlitShade } from '../../src/render/raycast';
import { buildTextures } from '../../src/render/textures';
import { parseLevel } from '../../src/level/parse';

function fill(v: number, w = 8, h = SCREEN_H) {
  const fb = createFramebuffer(w, h);
  fb.rgb.fill(v);
  return fb;
}
const red = (px: number) => px & 0xff;

describe('postProcess', () => {
  it('postProcess maps 0 to black and clamps', () => {
    const fb = fill(0);
    postProcess(fb, 1);
    for (let i = 0; i < 8 * VIEW_H; i++) expect(fb.out[i]).toBe(0xff000000);
    const hi = fill(50);
    postProcess(hi, 1);
    for (let i = 0; i < 8 * VIEW_H; i++) expect(hi.out[i]).toBe(0xffffffff);
    const neg = fill(-3);
    postProcess(neg, 1);
    expect(neg.out[0]).toBe(0xff000000);
  });

  it('leaves HUD rows untouched', () => {
    const fb = fill(1);
    fb.out.fill(0x12345678);
    postProcess(fb, 1);
    expect(fb.out[VIEW_H * 8]).toBe(0x12345678);
    expect(fb.out[8 * SCREEN_H - 1]).toBe(0x12345678);
  });

  it('packs ABGR little-endian', () => {
    const fb = createFramebuffer(4, SCREEN_H);
    fb.rgb[0] = 50;
    postProcess(fb, 1);
    expect(fb.out[0]).toBe(0xff0000ff);
  });

  it('gamma brightens midtones', () => {
    const a = fill(0.2);
    const b = fill(0.2);
    postProcess(a, 1);
    postProcess(b, 1.8);
    expect(red(b.out[0]!)).toBeGreaterThan(red(a.out[0]!));
    postProcess(b, 1);
    expect(red(b.out[0]!)).toBe(red(a.out[0]!));
  });

  it('quantizes to 20 levels per channel and dithers', () => {
    const fb = fill(0.07, 16);
    postProcess(fb, 1);
    const values = new Set<number>();
    for (let i = 0; i < 16 * VIEW_H; i++) values.add(red(fb.out[i]!));
    for (const v of values) {
      const lvl = (v / 255) * 20;
      expect(Math.abs(lvl - Math.round(lvl))).toBeLessThan(0.05);
    }
    expect(values.size).toBeGreaterThanOrEqual(2);
    expect(values.size).toBeLessThanOrEqual(2);
  });
});

describe('Framebuffer.pixDist', () => {
  it('drawWorldGeometry fills pixDist for the centre pixel as castRay dist times ray length', () => {
    const level = parseLevel({
      id: 't',
      name: 'T',
      grid: ['#######', '#.....#', '#.....#', '#.....#', '#######'],
      objects: [],
      player: { x: 2.5, y: 2.5, facing: 'E' },
    });
    const world = createWorld(level, 1, DEFAULT_LOADOUT);
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWorldGeometry(fb, world, buildTextures(1), unlitShade);
    const cam = cameraFromPlayer(world.player);
    const x = SCREEN_W / 2;
    const cameraX = (2 * (x + 0.5)) / SCREEN_W - 1;
    const rdx = cam.dirX + cam.planeX * cameraX;
    const rdy = cam.dirY + cam.planeY * cameraX;
    const hit = castRay(world, cam.pos.x, cam.pos.y, rdx, rdy);
    const expected = hit.dist * Math.hypot(rdx, rdy);
    const centre = fb.pixDist[(VIEW_H / 2) * SCREEN_W + x]!;
    expect(centre).toBeCloseTo(expected, 3);
    // floor pixel: Euclidean distance exceeds the perpendicular row distance, ceiling mirrors it
    const floorPx = fb.pixDist[(VIEW_H - 1) * SCREEN_W + 5]!;
    const ceilPx = fb.pixDist[0 * SCREEN_W + 5]!;
    expect(floorPx).toBeGreaterThan(0);
    expect(floorPx).toBeCloseTo(ceilPx, 3);
  });
});
