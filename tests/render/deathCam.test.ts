import { describe, expect, it } from 'vitest';
import { buildDecor } from '../../src/art/decor';
import { buildEnemyArt } from '../../src/art/enemies';
import { buildFpWeapons } from '../../src/art/fpWeapons';
import { buildItems } from '../../src/art/items';
import type { Sprite } from '../../src/art/paperdoll';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import {
  DEATH_DARK_LEVEL,
  DEATH_DARK_SEC,
  DEATH_EYE_Z,
  DEATH_FALL_SEC,
  DEATH_TEXT_SEC,
  darkenView,
  deathCam,
  rollView,
  rollZoom,
  type DeathCam,
} from '../../src/render/deathCam';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import type { Framebuffer } from '../../src/render/framebuffer';
import { EYE_Z, cameraFromPlayer, drawWorldGeometry, unlitShade } from '../../src/render/raycast';
import type { Camera } from '../../src/render/raycast';
import { drawSprites } from '../../src/render/sprites';
import { buildTextures } from '../../src/render/textures';
import { WeaponBob } from '../../src/render/weaponView';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { levelOf } from './helpers';

const HALF = VIEW_H / 2;
const MID = SCREEN_W / 2;

function fnv(a: Uint32Array): string {
  let h = 0x811c9dc5;
  for (const v of a) {
    for (let k = 0; k < 4; k++) {
      h ^= (v >>> (8 * k)) & 255;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h.toString(16).padStart(8, '0');
}

describe('deathCam timeline', () => {
  it('starts at eye height, upright, weapon in hand, not dark, no text', () => {
    expect(deathCam(0)).toEqual({ z: EYE_Z, roll: 0, weaponDrop: 0, dark: 0, textVisible: false });
    expect(deathCam(-1)).toEqual(deathCam(0));
    expect(EYE_Z).toBe(0.5);
  });

  it('ends the fall on the floor, rolled 90 degrees clockwise, the weapon gone, before any darkening', () => {
    expect(DEATH_FALL_SEC).toBe(0.8);
    expect(DEATH_EYE_Z).toBe(0.06);
    const end = deathCam(DEATH_FALL_SEC);
    expect(end).toEqual({ z: DEATH_EYE_Z, roll: Math.PI / 2, weaponDrop: 1, dark: 0, textVisible: false });
    expect(deathCam(DEATH_FALL_SEC / 2).weaponDrop).toBe(1);
    expect(deathCam(DEATH_FALL_SEC / 2 - 0.05).weaponDrop).toBeLessThan(1);
  });

  it('falls eased in: slow at first, fastest at the end', () => {
    const mid = deathCam(DEATH_FALL_SEC / 2);
    expect(mid.z).toBeGreaterThan((EYE_Z + DEATH_EYE_Z) / 2);
    expect(mid.roll).toBeLessThan(Math.PI / 4);
  });

  it('darkens to DEATH_DARK_LEVEL over DEATH_DARK_SEC, then shows the text', () => {
    expect(DEATH_DARK_SEC).toBe(1);
    expect(DEATH_DARK_LEVEL).toBe(0.2);
    expect(DEATH_TEXT_SEC).toBeCloseTo(DEATH_FALL_SEC + DEATH_DARK_SEC, 12);
    const before = deathCam(DEATH_TEXT_SEC - 0.01);
    expect(before.textVisible).toBe(false);
    expect(before.dark).toBeLessThan(1 - DEATH_DARK_LEVEL);
    const done = deathCam(DEATH_TEXT_SEC);
    expect(done).toEqual({ z: DEATH_EYE_Z, roll: Math.PI / 2, weaponDrop: 1, dark: 1 - DEATH_DARK_LEVEL, textVisible: true });
    expect(deathCam(60)).toEqual(done);
  });

  it('z falls, roll, weapon drop and dark grow, all monotonically', () => {
    let prev: DeathCam = deathCam(0);
    for (let t = 0.01; t <= 3; t += 0.01) {
      const c = deathCam(t);
      expect(c.z, `z ${t}`).toBeLessThanOrEqual(prev.z);
      expect(c.roll, `roll ${t}`).toBeGreaterThanOrEqual(prev.roll);
      expect(c.weaponDrop, `weapon ${t}`).toBeGreaterThanOrEqual(prev.weaponDrop);
      expect(c.dark, `dark ${t}`).toBeGreaterThanOrEqual(prev.dark);
      if (prev.textVisible) expect(c.textVisible).toBe(true);
      prev = c;
    }
  });
});

/** View rows filled with distinct non-black colours (the pixel index in the low 24 bits), HUD rows grey. */
function indexed(): Framebuffer {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  for (let i = 0; i < SCREEN_W * VIEW_H; i++) fb.out[i] = (0xff000000 | (i + 1)) >>> 0;
  fb.out.fill(0xff404040, SCREEN_W * VIEW_H);
  return fb;
}
const srcIndex = (v: number): number => (v & 0xffffff) - 1;

describe('rollView', () => {
  it('0 degrees leaves the frame as it is', () => {
    const fb = indexed();
    const before = fb.out.slice();
    rollView(fb, 0);
    expect(fb.out).toEqual(before);
  });

  it('zooms just enough to leave no empty corner: 2x at 90 degrees for 320x160', () => {
    expect(rollZoom(0)).toBe(1);
    expect(rollZoom(Math.PI / 2)).toBeCloseTo(2, 12);
  });

  it('turns the picture clockwise: a pixel right of the centre ends up below it, twice as far at 90 degrees', () => {
    /** Centre of the 2x2 block of screen pixels that show source pixel (px, py) after the roll. */
    const landing = (fb: Framebuffer, px: number, py: number): [number, number] => {
      let n = 0;
      let x = 0;
      let y = 0;
      for (let i = 0; i < SCREEN_W * VIEW_H; i++) {
        if (srcIndex(fb.out[i]!) !== py * SCREEN_W + px) continue;
        n++;
        x += (i % SCREEN_W) + 0.5;
        y += Math.floor(i / SCREEN_W) + 0.5;
      }
      expect(n).toBe(4);
      return [x / n, y / n];
    };
    const fb = indexed();
    rollView(fb, Math.PI / 2);
    // Source pixel centre 20.5 px right of (and 0.5 below) the view centre: turned 90 degrees clockwise and zoomed 2x
    // it shows 41 px below (and 1 px left of) the centre.
    expect(landing(fb, MID + 20, HALF)).toEqual([MID - 1, HALF + 41]);
    // A pixel 19.5 px above the centre ends up 39 px right of it.
    expect(landing(fb, MID, HALF - 20)).toEqual([MID + 39, HALF + 1]);
  });

  it('writes every view pixel from inside the view at 0, 30, 60 and 90 degrees and many angles between', () => {
    const angles = [0, 30, 60, 90].map((d) => (d * Math.PI) / 180);
    for (let a = 0; a <= Math.PI / 2 + 1e-9; a += Math.PI / 180) angles.push(a);
    for (const a of angles) {
      const fb = indexed();
      rollView(fb, a);
      for (let i = 0; i < SCREEN_W * VIEW_H; i++) {
        const s = srcIndex(fb.out[i]!);
        if (s < 0 || s >= SCREEN_W * VIEW_H) throw new Error(`angle ${a}: pixel ${i} not written (${fb.out[i]})`);
      }
    }
  });

  it('leaves the HUD rows alone', () => {
    const fb = indexed();
    rollView(fb, 1.0);
    for (let i = SCREEN_W * VIEW_H; i < SCREEN_W * SCREEN_H; i++) expect(fb.out[i]).toBe(0xff404040);
  });
});

describe('darkenView', () => {
  it('scales every view pixel per channel and keeps alpha; HUD rows untouched', () => {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    fb.out.fill(0xff6496c8, 0, SCREEN_W * VIEW_H);
    fb.out.fill(0xff404040, SCREEN_W * VIEW_H);
    darkenView(fb, 0.5);
    expect(fb.out[0]).toBe(0xff324b64);
    expect(fb.out[SCREEN_W * VIEW_H - 1]).toBe(0xff324b64);
    expect(fb.out[SCREEN_W * VIEW_H]).toBe(0xff404040);
    const same = createFramebuffer(SCREEN_W, SCREEN_H);
    same.out.fill(0xff6496c8);
    darkenView(same, 0);
    expect(same.out[5]).toBe(0xff6496c8);
  });
});

/** A long east-west corridor; the player at x 1.5 looking east sees floor and ceiling all the way to the east wall. */
function corridor() {
  const level = levelOf(['#############', '#...........#', '#############'], []);
  return createWorld(level, 1, DEFAULT_LOADOUT);
}

function camAt(world: ReturnType<typeof corridor>, z: number): Camera {
  return { ...cameraFromPlayer(world.player), z };
}

describe('eye height in the projection', () => {
  const tex = buildTextures(1);

  it('cameraFromPlayer keeps the eye at 0.5', () => {
    expect(cameraFromPlayer(corridor().player).z).toBe(0.5);
  });

  for (const z of [DEATH_EYE_Z, 0.2, 0.5, 0.8]) {
    it(`z ${z}: the far wall's bottom edge meets the floor row of its distance, its top the ceiling row`, () => {
      const world = corridor();
      const fb = createFramebuffer(SCREEN_W, SCREEN_H);
      drawWorldGeometry(fb, world, tex, unlitShade, camAt(world, z));
      const x = MID;
      const D = fb.depth[x]!;
      expect(D).toBeCloseTo(10.5, 6);
      const cameraX = (2 * (x + 0.5)) / SCREEN_W - 1;
      const rl = Math.hypot(1, 0.66 * cameraX);
      const wallDist = D * rl;
      const rows: number[] = [];
      for (let y = 0; y < VIEW_H; y++) if (fb.pixDist[y * SCREEN_W + x] === Math.fround(wallDist)) rows.push(y);
      expect(rows.length).toBeGreaterThan(0);
      const first = rows[0]!;
      const last = rows[rows.length - 1]!;
      expect(rows.length).toBe(last - first + 1);
      // The wall spans heights 0..1 with the eye at z: bottom at HALF + z*H/D, top at HALF - (1-z)*H/D.
      expect(Math.abs(last + 1 - (HALF + (z * VIEW_H) / D))).toBeLessThanOrEqual(1);
      expect(Math.abs(first - (HALF - ((1 - z) * VIEW_H) / D))).toBeLessThanOrEqual(1);
      // The floor row right under the wall is nearer than the wall, and the row the wall's last pixel sits on would
      // be farther: the wall stands on the floor. Likewise the ceiling above it.
      if (last + 1 < VIEW_H) {
        expect(fb.pixDist[(last + 1) * SCREEN_W + x]! / rl).toBeLessThanOrEqual(D * (1 + 1e-6));
        expect((z * VIEW_H) / (last + 0.5 - HALF)).toBeGreaterThan(D);
      }
      if (first > 0) {
        expect(fb.pixDist[(first - 1) * SCREEN_W + x]! / rl).toBeLessThanOrEqual(D * (1 + 1e-6));
        expect(((1 - z) * VIEW_H) / (HALF - first - 0.5)).toBeGreaterThan(D);
      }
    });

    it(`z ${z}: a sprite's bottom row sits on the floor line under it`, () => {
      const world = corridor();
      const cam = camAt(world, z);
      const geo = createFramebuffer(SCREEN_W, SCREEN_H);
      drawWorldGeometry(geo, world, tex, unlitShade, cam);
      const sprite: Sprite = { w: 8, h: 8, px: new Uint8Array(64).fill(3) };
      for (const d of [1.5, 3, 6]) {
        const fb = createFramebuffer(SCREEN_W, SCREEN_H);
        fb.depth.fill(100);
        drawSprites(fb, [{ x: cam.pos.x + d, y: cam.pos.y, sprite, mirror: false, scale: 0.3 }], cam, () => [1, 1, 1]);
        let bottom = -1;
        for (let y = 0; y < VIEW_H; y++) if (fb.spriteDepth[y * SCREEN_W + MID]! < Infinity) bottom = y;
        expect(bottom, `d ${d}`).toBeGreaterThan(0);
        // Feet at height 0 with the eye at z: HALF + z*H/d (unless that is below the view).
        const feet = HALF + (z * VIEW_H) / d;
        if (feet < VIEW_H) expect(Math.abs(bottom + 1 - feet), `d ${d}`).toBeLessThanOrEqual(1);
        else expect(bottom).toBe(VIEW_H - 1);
        // Floor rows: perpendicular distance of the floor row below the sprite is <= d, of its own row > d.
        const rl = Math.hypot(1, 0.66 * ((2 * (MID + 0.5)) / SCREEN_W - 1));
        if (bottom + 1 < VIEW_H) expect(geo.pixDist[(bottom + 1) * SCREEN_W + MID]! / rl, `d ${d}`).toBeLessThanOrEqual(d * (1 + 1e-6));
        expect(geo.pixDist[bottom * SCREEN_W + MID]! / rl, `d ${d}`).toBeGreaterThan(d);
      }
    });
  }
});

const level = parseLevel(TEST_LEVEL);
const baked = bakeLighting(level);
const tex = buildTextures(1);
const art = { ...buildEnemyArt(), items: buildItems(), decor: buildDecor() };
const fp = buildFpWeapons();
const VIEWS = [
  { x: 3.5, y: 2.5, a: Math.PI, hash: '69fdcf23' },
  { x: 9.5, y: 2.5, a: 0, hash: '877589b8' },
  { x: 16.5, y: 2.5, a: Math.PI, hash: '0bb3a1f2' },
  { x: 3.5, y: 4.5, a: -2.2, hash: 'a0e745ea' },
];
function frame(x: number, y: number, a: number, death?: DeathCam, crosshair = true): Framebuffer {
  const world = createWorld(level, 1, { health: 100, ammo: 8, weapons: ['knife', 'pistol'], current: 'pistol' });
  world.player.pos = { x, y };
  world.player.angle = a;
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  const weapon = { art: fp, bob: new WeaponBob() };
  renderView(fb, world, tex, baked, 1.25, [], 1, art, weapon, crosshair ? { hit: null } : undefined, death);
  return fb;
}

describe('renderView with the death camera', () => {
  it('without it, and with the upright pose of t = 0, every TEST_LEVEL view hashes as at BASE 776f4de', () => {
    for (const v of VIEWS) {
      expect(fnv(frame(v.x, v.y, v.a).out), JSON.stringify(v)).toBe(v.hash);
      expect(fnv(frame(v.x, v.y, v.a, deathCam(0), false).out), JSON.stringify(v)).toBe(
        fnv(frame(v.x, v.y, v.a, undefined, false).out),
      );
    }
  });

  it('never draws the crosshair while dead', () => {
    const v = VIEWS[1]!;
    expect(fnv(frame(v.x, v.y, v.a, deathCam(0), true).out)).toBe(fnv(frame(v.x, v.y, v.a, deathCam(0), false).out));
  });

  it('slides the weapon down, and draws none once it has dropped', () => {
    const v = VIEWS[1]!;
    const pose = (weaponDrop: number): DeathCam => ({ ...deathCam(0), weaponDrop });
    const noWeapon = createFramebuffer(SCREEN_W, SCREEN_H);
    const world = createWorld(level, 1, { health: 100, ammo: 8, weapons: ['knife', 'pistol'], current: 'pistol' });
    world.player.pos = { x: v.x, y: v.y };
    world.player.angle = v.a;
    renderView(noWeapon, world, tex, baked, 1.25, [], 1, art);
    expect(fnv(frame(v.x, v.y, v.a, pose(1)).out)).toBe(fnv(noWeapon.out));
    // The topmost row that differs from the weaponless frame moves down as the weapon drops.
    const topDiff = (fb: Framebuffer): number => {
      for (let i = 0; i < SCREEN_W * VIEW_H; i++) if (fb.out[i] !== noWeapon.out[i]) return Math.floor(i / SCREEN_W);
      return VIEW_H;
    };
    const up = topDiff(frame(v.x, v.y, v.a, pose(0)));
    const half = topDiff(frame(v.x, v.y, v.a, pose(0.5)));
    expect(up).toBeLessThan(VIEW_H);
    expect(half).toBeGreaterThan(up + 20);
    expect(half).toBeLessThan(VIEW_H);
  });

  it('rolls and darkens the packed view after the pass, HUD rows untouched', () => {
    const v = VIEWS[0]!;
    const end = deathCam(DEATH_TEXT_SEC);
    const got = frame(v.x, v.y, v.a, end);
    const want = frame(v.x, v.y, v.a, { ...end, roll: 0, dark: 0 }, false);
    rollView(want, end.roll);
    darkenView(want, end.dark);
    expect(fnv(got.out)).toBe(fnv(want.out));
    for (let i = SCREEN_W * VIEW_H; i < SCREEN_W * SCREEN_H; i++) expect(got.out[i]).toBe(0);
  });

  it('a lower eye changes the picture (the drop goes through the renderer)', () => {
    const v = VIEWS[0]!;
    const low = frame(v.x, v.y, v.a, { ...deathCam(0), z: DEATH_EYE_Z }, false);
    expect(fnv(low.out)).not.toBe(fnv(frame(v.x, v.y, v.a, deathCam(0), false).out));
  });
});
