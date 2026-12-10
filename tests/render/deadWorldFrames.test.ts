import { describe, expect, it } from 'vitest';
import { buildEnemyArt } from '../../src/art/enemies';
import { buildFpWeapons } from '../../src/art/fpWeapons';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import { deathCam } from '../../src/render/deathCam';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import type { Camera } from '../../src/render/raycast';
import { enemySpriteDraws } from '../../src/render/sprites';
import { buildTextures } from '../../src/render/textures';
import { drawWeaponView } from '../../src/render/weaponView';
import type { Enemy } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const ART = buildEnemyArt();
/** Camera west of the enemy looking east. */
const CAM: Camera = { pos: { x: 1.5, y: 1.5 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };

/** One enemy of `kind` 5 tiles east of the camera, facing west (front view). */
function world(kind: Enemy['kind']) {
  const w = createWorld(
    parseLevel({
      id: 't',
      name: 'T',
      grid: ['#########', '#.......#', '#########'],
      objects: [
        kind === 'boss'
          ? { type: 'boss', id: 'ratzenhuber', x: 6.5, y: 1.5, facing: 'W', arena: { x0: 1, y0: 1, x1: 7, y1: 1 } }
          : { type: 'enemy', kind, x: 6.5, y: 1.5, facing: 'W' },
      ],
      player: { x: 1, y: 1, facing: 'E' },
    }),
    1,
    DEFAULT_LOADOUT,
  );
  w.tick = 100;
  return w;
}
const draw = (w: ReturnType<typeof world>) => enemySpriteDraws(w, CAM, ART)[0]!;
/** Byte-equal typed arrays (cheap to report when they differ). */
function same(a: ArrayBufferView, b: ArrayBufferView): boolean {
  const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

describe('no firing frames once the player is dead (18d fix 1)', () => {
  for (const kind of ['guard', 'soldier', 'dog', 'boss'] as const) {
    const set = ART[kind];

    it(`${kind}: a shot or bite on the death tick shows the stand frame while dead, the fire frame while playing`, () => {
      const w = world(kind);
      const e = w.enemies[0]!;
      e.state = 'chase';
      e.lastShotTick = w.tick;
      expect(draw(w).sprite).toBe(set.shoot[1]);
      w.status = 'dead';
      expect(draw(w)).toMatchObject({ sprite: set.views.front[0], mirror: false });
    });

    it(`${kind}: attacking (aim or snarl) shows the stand frame while dead`, () => {
      const w = world(kind);
      const e = w.enemies[0]!;
      e.state = 'attack';
      expect(draw(w).sprite).toBe(set.shoot[0]);
      w.status = 'dead';
      expect(draw(w).sprite).toBe(set.views.front[0]);
      e.lastShotTick = w.tick - 2;
      expect(draw(w).sprite).toBe(set.views.front[0]);
    });

    it(`${kind}: pain and death frames stay while the player is dead`, () => {
      const w = world(kind);
      const e = w.enemies[0]!;
      w.status = 'dead';
      if (set.pain) {
        e.state = 'pain';
        expect(draw(w).sprite).toBe(set.pain);
      }
      e.state = 'dead';
      e.deathTick = w.tick - 9;
      e.lastShotTick = w.tick;
      expect(draw(w).sprite).toBe(set.death[1]);
    });
  }
});

const level = parseLevel(TEST_LEVEL);
const baked = bakeLighting(level);
const tex = buildTextures(1);
const FP = buildFpWeapons();

describe('no muzzle-flash light on the dead screen (18d fix 1)', () => {
  it('renderView with the death camera ignores dynamic lights', () => {
    const w = createWorld(level, 1, DEFAULT_LOADOUT);
    w.player.pos = { x: 3.5, y: 2.5 };
    w.player.angle = Math.PI;
    w.status = 'dead';
    const flash = [{ x: 3.0, y: 2.5, color: [1, 0.9, 0.7] as [number, number, number], intensity: 3, radius: 4 }];
    const pose = deathCam(0.3);
    const lit = createFramebuffer(SCREEN_W, SCREEN_H);
    renderView(lit, w, tex, baked, 1, flash, 1, ART, undefined, undefined, pose);
    const dark = createFramebuffer(SCREEN_W, SCREEN_H);
    renderView(dark, w, tex, baked, 1, [], 1, ART, undefined, undefined, pose);
    expect(same(lit.out, dark.out)).toBe(true);
    // While playing the same light still shows.
    const live = createFramebuffer(SCREEN_W, SCREEN_H);
    renderView(live, w, tex, baked, 1, flash, 1, ART);
    const plain = createFramebuffer(SCREEN_W, SCREEN_H);
    renderView(plain, w, tex, baked, 1, [], 1, ART);
    expect(same(live.out, plain.out)).toBe(false);
  });
});

describe('the falling weapon shows its idle frame (18d fix 1)', () => {
  it('dying right after one\'s own shot draws the idle sprite, not the fire or recover frame', () => {
    const dead = createWorld(level, 1, DEFAULT_LOADOUT);
    dead.tick = 100;
    dead.player.current = 'pistol';
    dead.player.lastShotWeapon = 'pistol';
    dead.player.lastShotTick = 99;
    const idle = createWorld(level, 1, DEFAULT_LOADOUT);
    idle.tick = 100;
    idle.player.current = 'pistol';
    const light = [0.5, 0.5, 0.5] as const;
    const firing = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWeaponView(firing, dead, FP, light, { dx: 0, dy: 0 });
    const ref = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWeaponView(ref, idle, FP, light, { dx: 0, dy: 0 });
    // Alive the shot shows (existing behaviour)...
    expect(same(firing.rgb, ref.rgb)).toBe(false);
    // ...dead it is the idle frame.
    dead.status = 'dead';
    const fallen = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWeaponView(fallen, dead, FP, light, { dx: 0, dy: 0 });
    expect(same(fallen.rgb, ref.rgb)).toBe(true);
  });
});
