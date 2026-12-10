import { describe, expect, it } from 'vitest';
import type { Sprite } from '../../src/art/paperdoll';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { bakeLighting } from '../../src/render/bake';
import type { BakedLight } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import { FIXTURE_COVER, drawLampFixtures } from '../../src/render/fixtures';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { drawLampGlows } from '../../src/render/lighting';
import type { FrameLight } from '../../src/render/lighting';
import type { Camera } from '../../src/render/raycast';
import { drawSprites } from '../../src/render/sprites';
import { buildTextures } from '../../src/render/textures';
import { buildGuard } from '../../src/art/guard';

/** Camera at the origin looking east; +y is screen right. */
const CAM: Camera = { pos: { x: 0, y: 0 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };
const BRIGHT = (): [number, number, number] => [1, 1, 1];
const DARK = (): [number, number, number] => [0, 0, 0];
const MID = SCREEN_W / 2;
const HALF = VIEW_H / 2;
const WARM: [number, number, number] = [1, 0.78, 0.5];
const RED: [number, number, number] = [1, 0.12, 0.08];

/** A lamp at eye height on the wall straight ahead (face at x = 4): its bulb projects onto the screen centre. */
const FRONT: BakedLight = {
  id: 0, x: 3.88, y: 0, z: 0.5, color: WARM, alarmOnly: false, mode: 'steady', power: 2.4,
  red: false, mount: { nx: -1, ny: 0, dist: 0.12 },
};
/** A lamp at eye height on the wall to the right (face at y = 1), 3 tiles ahead: seen from the side. */
const SIDE: BakedLight = { ...FRONT, x: 3, y: 0.88, mount: { nx: 0, ny: -1, dist: 0.12 } };
const frameOf = (l: BakedLight, on: number): FrameLight => ({ x: l.x, y: l.y, z: l.z, color: l.color, intensity: on * l.power, on });

function freshFb(wall: number) {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.depth.fill(wall);
  return fb;
}
type Fb = ReturnType<typeof freshFb>;
const rgbAt = (fb: Fb, x: number, y: number): [number, number, number] => {
  const i = (y * fb.w + x) * 3;
  return [fb.rgb[i]!, fb.rgb[i + 1]!, fb.rgb[i + 2]!];
};
const drawn = (fb: Fb): number[] => {
  const res: number[] = [];
  for (let p = 0; p < fb.w * VIEW_H; p++) if (fb.rgb[p * 3]! + fb.rgb[p * 3 + 1]! + fb.rgb[p * 3 + 2]! > 0) res.push(p);
  return res;
};
const screenX = (wx: number, wy: number): number => MID * (1 + wy / 0.66 / wx);

describe('drawLampFixtures', () => {
  it('draws a small fixture around the bulb of a wall-mounted lamp', () => {
    const fb = freshFb(4);
    drawLampFixtures(fb, CAM, [FRONT], [frameOf(FRONT, 1)], BRIGHT);
    const px = drawn(fb);
    expect(px.length).toBeGreaterThan(20);
    expect(rgbAt(fb, MID, HALF)[0]).toBeGreaterThan(0);
    // Small: within 0.15 tiles of the bulb at 3.88 tiles (about 6 px), and nothing in the HUD rows.
    const reach = Math.ceil((0.15 * VIEW_H) / 3.88);
    for (const p of px) {
      expect(Math.abs((p % fb.w) - MID)).toBeLessThanOrEqual(reach);
      expect(Math.abs(Math.floor(p / fb.w) - HALF)).toBeLessThanOrEqual(reach);
    }
    for (let i = VIEW_H * fb.w * 3; i < fb.rgb.length; i++) expect(fb.rgb[i]).toBe(0);
  });

  it('writes pixDist (camera distance) and spriteDepth for every fixture pixel', () => {
    const fb = freshFb(4);
    drawLampFixtures(fb, CAM, [FRONT], [frameOf(FRONT, 1)], BRIGHT);
    for (const p of drawn(fb)) {
      const cameraX = (2 * ((p % fb.w) + 0.5)) / fb.w - 1;
      const rl = Math.hypot(1, 0.66 * cameraX);
      // Between the wall plate (just off the face at 4) and the bulb plane at 3.88.
      expect(fb.pixDist[p]! / rl).toBeGreaterThan(3.87);
      expect(fb.pixDist[p]! / rl).toBeLessThan(4);
      expect(fb.spriteDepth[p]).toBeLessThan(4);
      expect(fb.spriteDepth[p]).toBeGreaterThan(3.88 - FIXTURE_COVER - 1e-3);
    }
    expect(fb.pixDist[HALF * fb.w + MID]).toBeCloseTo(3.88 * Math.hypot(1, 0.66 / SCREEN_W), 3);
    expect(fb.pixDist[0]).toBe(0);
    expect(fb.spriteDepth[0]).toBe(Infinity);
  });

  it('is not drawn behind a closer wall', () => {
    const fb = freshFb(2);
    drawLampFixtures(fb, CAM, [FRONT], [frameOf(FRONT, 1)], BRIGHT);
    expect(drawn(fb)).toEqual([]);
    expect(Array.from(fb.pixDist).every((v) => v === 0)).toBe(true);
  });

  it('is hidden column by column where a wall is nearer', () => {
    const fb = freshFb(4);
    for (let x = MID; x < fb.w; x++) fb.depth[x] = 2;
    drawLampFixtures(fb, CAM, [FRONT], [frameOf(FRONT, 1)], BRIGHT);
    const px = drawn(fb);
    expect(px.length).toBeGreaterThan(5);
    for (const p of px) expect(p % fb.w).toBeLessThan(MID);
  });

  it('is hidden behind a nearer sprite and covers a farther one', () => {
    const block: Sprite = { w: 8, h: 8, px: new Uint8Array(64).fill(3) };
    const near = freshFb(4);
    drawSprites(near, [{ x: 2, y: 0, sprite: block, mirror: false, scale: 1 }], CAM, BRIGHT);
    const before = Float32Array.from(near.rgb);
    drawLampFixtures(near, CAM, [FRONT], [frameOf(FRONT, 1)], BRIGHT);
    expect(Array.from(near.rgb)).toEqual(Array.from(before));

    const far = freshFb(30);
    drawSprites(far, [{ x: 8, y: 0, sprite: block, mirror: false, scale: 1 }], CAM, BRIGHT);
    const sprite = rgbAt(far, MID, HALF);
    drawLampFixtures(far, CAM, [FRONT], [frameOf(FRONT, 1)], BRIGHT);
    expect(rgbAt(far, MID, HALF)).not.toEqual(sprite);
  });

  it('a lamp without a mount gets no fixture', () => {
    const fb = freshFb(30);
    const free: BakedLight = { ...FRONT, mount: null };
    const { mount: _m, red: _r, ...legacy } = FRONT;
    drawLampFixtures(fb, CAM, [free, legacy], [frameOf(free, 1), frameOf(free, 1)], BRIGHT);
    expect(drawn(fb)).toEqual([]);
  });

  it('skips lamps behind the camera or at the near plane', () => {
    const fb = freshFb(30);
    const behind: BakedLight = { ...FRONT, x: -2 };
    const touching: BakedLight = { ...FRONT, x: 0.05 };
    drawLampFixtures(fb, CAM, [behind, touching], [frameOf(behind, 1), frameOf(touching, 1)], BRIGHT);
    expect(drawn(fb)).toEqual([]);
  });

  it('the glass is emissive when on and dim glass when off, the metal is lit by the scene', () => {
    const on = freshFb(4);
    const off = freshFb(4);
    const dark = freshFb(4);
    drawLampFixtures(on, CAM, [FRONT], [frameOf(FRONT, 1)], BRIGHT);
    drawLampFixtures(off, CAM, [FRONT], [frameOf(FRONT, 0)], BRIGHT);
    drawLampFixtures(dark, CAM, [FRONT], [frameOf(FRONT, 0)], DARK);
    const glassOn = rgbAt(on, MID, HALF);
    const glassOff = rgbAt(off, MID, HALF);
    expect(glassOn[0]).toBeGreaterThan(glassOff[0] + 0.5);
    expect(glassOff[0]).toBeGreaterThan(0.1);
    expect(glassOff[0]).toBeLessThan(0.6);
    expect(rgbAt(dark, MID, HALF)[0]).toBeGreaterThan(0.05); // unlit glass keeps a sheen
    // The shade just above the bulb: metal, the same whether the lamp is on or off, darker in the dark.
    const sy = HALF - 2;
    expect(rgbAt(on, MID, sy)).toEqual(rgbAt(off, MID, sy));
    expect(rgbAt(on, MID, sy)[0]).toBeLessThan(0.3);
    expect(rgbAt(dark, MID, sy)[0]).toBeLessThan(rgbAt(on, MID, sy)[0]);
    expect(rgbAt(dark, MID, sy)[0]).toBeGreaterThan(0);
  });

  it('a red lamp has red glass', () => {
    const fb = freshFb(4);
    const red: BakedLight = { ...FRONT, color: RED, red: true, alarmOnly: true };
    drawLampFixtures(fb, CAM, [red], [frameOf(red, 0)], BRIGHT);
    const c = rgbAt(fb, MID, HALF);
    expect(c[0]).toBeGreaterThan(c[1] * 3);
    expect(c[0]).toBeGreaterThan(0.2);
  });

  it('the glow core comes from the bulb and the shade hides it', () => {
    const fb = freshFb(4);
    const fl = frameOf(FRONT, 1);
    drawLampFixtures(fb, CAM, [FRONT], [fl], BRIGHT);
    const shade = rgbAt(fb, MID, HALF - 2);
    drawLampGlows(fb, CAM, [fl]);
    const core = rgbAt(fb, MID, HALF);
    expect(core[0]).toBeCloseTo(0.6 + 0.6, 5);
    expect(core[1]).toBeCloseTo(0.6 + 0.78 * 0.6, 5);
    expect(rgbAt(fb, MID, HALF - 2)).toEqual(shade);
    // The halo still lands on the wall beside the fixture.
    expect(rgbAt(fb, MID + 6, HALF + 2)[0]).toBeGreaterThan(0);
  });

  it('from the side an arm joins the bulb to the wall', () => {
    const fb = freshFb(30);
    drawLampFixtures(fb, CAM, [SIDE], [frameOf(SIDE, 1)], BRIGHT);
    const bulbX = Math.round(screenX(3, 0.88));
    const wallX = Math.round(screenX(3, 1));
    expect(wallX - bulbX).toBeGreaterThanOrEqual(5);
    // One row above the bulb top holds metal in every column from the bulb to the wall.
    const scale = VIEW_H / 3;
    const armY = Math.floor(HALF - (0.035 + 0.026) * scale);
    for (let x = bulbX; x < wallX; x++) expect(rgbAt(fb, x, armY)[0]).toBeGreaterThan(0);
    // Nothing is drawn beyond the wall face, and the arm is nearer than the wall plate is wide.
    for (const p of drawn(fb)) expect(p % fb.w).toBeLessThanOrEqual(wallX);
    expect(fb.spriteDepth[armY * fb.w + bulbX + 3]).toBeCloseTo(3, 1);
  });

  it('draws far fixtures before near ones', () => {
    const fb = freshFb(30);
    const far: BakedLight = { ...FRONT, id: 1, x: 7.88, color: RED, red: true };
    for (const order of [
      [FRONT, far],
      [far, FRONT],
    ]) {
      fb.rgb.fill(0);
      fb.spriteDepth.fill(Infinity);
      drawLampFixtures(fb, CAM, order, order.map((l) => frameOf(l, 0)), BRIGHT);
      const c = rgbAt(fb, MID, HALF);
      expect(c[1]).toBeGreaterThan(c[0] * 0.5); // warm glass of the near lamp, not the red one behind it
    }
  });
});

describe('fixtures in the frame', () => {
  it('bakeLighting records the mount and the kind of every TEST_LEVEL lamp', () => {
    const baked = bakeLighting(parseLevel(TEST_LEVEL));
    expect(baked.lights).toHaveLength(9);
    for (const l of baked.lights) {
      expect(l.mount).not.toBeNull();
      expect(l.mount!.dist).toBeCloseTo(0.12, 6);
      expect(l.red).toBe(l.color[1] < 0.5);
    }
    expect(baked.lights[0]!.mount).toEqual({ nx: 0, ny: 1, dist: expect.closeTo(0.12, 6) });
  });

  it('renderView draws the fixture between the sprites and the fog', () => {
    const level = parseLevel(TEST_LEVEL);
    const world = createWorld(level, 1, DEFAULT_LOADOUT);
    world.enemies.length = 0;
    // Faces the left room's north-wall lamp (2.5, 1.12) from the south.
    world.player.pos = { x: 2.5, y: 2.9 };
    world.player.angle = -Math.PI / 2;
    const tex = buildTextures(1);
    const art = { guard: buildGuard() };
    const baked = bakeLighting(level);
    const bare = { ...baked, lights: baked.lights.map((l) => ({ ...l, mount: null })) };
    const a = createFramebuffer(SCREEN_W, SCREEN_H);
    const b = createFramebuffer(SCREEN_W, SCREEN_H);
    renderView(a, world, tex, baked, 2, [], 1, art);
    renderView(b, world, tex, bare, 2, [], 1, art);
    const scale = VIEW_H / 1.78;
    const bulbY = Math.round(HALF - 0.4 * scale);
    let diff = 0;
    for (let p = 0; p < VIEW_H * SCREEN_W; p++) {
      if (a.out[p] === b.out[p]) continue;
      diff++;
      expect(Math.abs((p % SCREEN_W) - MID)).toBeLessThanOrEqual(0.13 * scale);
      expect(Math.abs(Math.floor(p / SCREEN_W) - bulbY)).toBeLessThanOrEqual(0.15 * scale);
    }
    expect(diff).toBeGreaterThan(20);
    // The fixture is nearer than its wall (1.9 away), so the fog pass saw a smaller distance there.
    const shadeP = Math.round(HALF - 0.45 * scale) * SCREEN_W + MID;
    expect(a.pixDist[shadeP]).toBeLessThan(b.pixDist[shadeP]!);
    expect(a.pixDist[shadeP]).toBeCloseTo(1.78, 1);
  });
});

describe('red lamp back plate', () => {
  const red: BakedLight = { ...FRONT, color: RED, red: true, alarmOnly: true };
  /** Columns with fixture pixels in screen row `y`. */
  const rowSpan = (fb: Fb, y: number): number => {
    let n = 0;
    for (let x = 0; x < fb.w; x++) if (rgbAt(fb, x, y)[0] > 0) n++;
    return n;
  };

  it('is at most 1.3 times as wide as the dome and centred behind it when seen head on', () => {
    const fb = freshFb(4);
    drawLampFixtures(fb, CAM, [red], [frameOf(red, 0)], BRIGHT);
    const dome = rowSpan(fb, HALF); // dome row (the plate is hidden behind it or peeks out beside it)
    let x0 = fb.w;
    let x1 = -1;
    for (const p of drawn(fb)) {
      x0 = Math.min(x0, p % fb.w);
      x1 = Math.max(x1, p % fb.w);
    }
    expect(dome).toBeGreaterThanOrEqual(3);
    expect(x1 - x0 + 1).toBeLessThanOrEqual(Math.ceil(dome * 1.3) + 1);
    expect(Math.abs((x0 + x1 + 1) / 2 - MID)).toBeLessThanOrEqual(1);
  });

  it('catches its own lamp light: brighter and redder when the lamp is on', () => {
    // From the side the plate is the last drawn column at the wall, clear of the dome.
    const side: BakedLight = { ...red, x: 3, y: 0.88, mount: { nx: 0, ny: -1, dist: 0.12 } };
    const on = freshFb(30);
    const off = freshFb(30);
    drawLampFixtures(on, CAM, [side], [frameOf(side, 1)], DARK);
    drawLampFixtures(off, CAM, [side], [frameOf(side, 0)], DARK);
    const wallX = Math.round(screenX(3, 0.99)) - 1;
    const a = rgbAt(on, wallX, HALF);
    const b = rgbAt(off, wallX, HALF);
    expect(b[0]).toBeGreaterThan(0);
    expect(a[0]).toBeGreaterThan(b[0] + 0.15);
    expect(a[0]).toBeGreaterThan(a[1] * 2);
  });
});
