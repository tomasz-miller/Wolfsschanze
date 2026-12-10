import { describe, expect, it } from 'vitest';
import { buildEnemyArt } from '../../src/art/enemies';
import { FLASH_INDICES } from '../../src/art/palette';
import type { Sprite } from '../../src/art/paperdoll';
import type { LevelObject } from '../../src/level/types';
import { parseLevel } from '../../src/level/parse';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import type { Camera } from '../../src/render/raycast';
import { ENEMY_SCALE, GUARD_SCALE, drawSprites, enemySpriteDraws } from '../../src/render/sprites';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const ART = buildEnemyArt();
/** Camera west of the enemy looking east. */
const CAM: Camera = { pos: { x: 1.5, y: 1.5 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };
const KINDS = ['guard', 'soldier', 'dog', 'boss'] as const;
type Kind = (typeof KINDS)[number];

function world(kind: Kind) {
  const enemy: LevelObject =
    kind === 'boss'
      ? { type: 'boss', id: 'ratzenhuber', x: 6.5, y: 1.5, facing: 'W', arena: { x0: 1, y0: 1, x1: 7, y1: 1 } }
      : { type: 'enemy', kind, x: 6.5, y: 1.5, facing: 'W' };
  const w = createWorld(
    parseLevel({
      id: 't',
      name: 'T',
      grid: ['#########', '#.......#', '#########'],
      objects: [enemy],
      player: { x: 1, y: 1, facing: 'E' },
    }),
    1,
    DEFAULT_LOADOUT,
  );
  w.tick = 100;
  return w;
}

describe('per-kind enemy sprite sets (R15a-2)', () => {
  it('each kind is drawn with its own set and world height', () => {
    for (const k of KINDS) {
      const w = world(k);
      expect(w.enemies[0]!.kind).toBe(k);
      const d = enemySpriteDraws(w, CAM, ART)[0]!;
      expect(d.sprite, k).toBe(ART[k].views.front[0]);
      expect(d.scale, k).toBe(ENEMY_SCALE[k]);
    }
    expect(ENEMY_SCALE.guard).toBe(GUARD_SCALE);
  });

  it('every state frame comes from the set of the kind', () => {
    for (const k of KINDS) {
      const set = ART[k];
      const w = world(k);
      const e = w.enemies[0]!;
      const sprite = (): Sprite => enemySpriteDraws(w, CAM, ART)[0]!.sprite;
      e.state = 'attack';
      expect(sprite(), k).toBe(set.shoot[0]);
      e.lastShotTick = w.tick - 1;
      expect(sprite(), k).toBe(set.shoot[1]);
      e.lastShotTick = -1e9;
      e.state = 'pain';
      expect(sprite(), k).toBe(set.pain);
      e.state = 'dead';
      e.deathTick = w.tick - 1000;
      expect(sprite(), k).toBe(set.death[set.death.length - 1]);
    }
  });

  it('a biting dog shows its bite frame, which has no muzzle flash (R15a-3)', () => {
    const w = world('dog');
    w.enemies[0]!.lastShotTick = w.tick;
    const { sprite } = enemySpriteDraws(w, CAM, ART)[0]!;
    expect(sprite).toBe(ART.dog.shoot[1]);
    expect(sprite.px.some((p) => FLASH_INDICES.includes(p))).toBe(false);
  });

  it('a kind without its own set falls back to the guard set at guard height', () => {
    for (const k of ['soldier', 'dog', 'boss'] as const) {
      const d = enemySpriteDraws(world(k), CAM, { guard: ART.guard })[0]!;
      expect(d.sprite, k).toBe(ART.guard.views.front[0]);
      expect(d.scale, k).toBe(GUARD_SCALE);
    }
  });

  it('world heights: the dog is a low animal, nobody is taller than a wall', () => {
    expect(ENEMY_SCALE.dog).toBeLessThanOrEqual(ENEMY_SCALE.guard / 2);
    expect(ENEMY_SCALE.soldier).toBeGreaterThanOrEqual(ENEMY_SCALE.guard);
    expect(ENEMY_SCALE.boss).toBeGreaterThan(ENEMY_SCALE.soldier);
    for (const k of KINDS) expect(ENEMY_SCALE[k]).toBeLessThan(1);
    // Pixels stay close to square and to the guard's size: the dog is not a squashed man.
    const density = (k: Kind): number => ART[k].views.front[0]!.h / ENEMY_SCALE[k];
    for (const k of KINDS) expect(Math.abs(density(k) / density('guard') - 1), k).toBeLessThan(0.1);
  });
});

describe('dog and boss stand on the floor line', () => {
  const VIEW_CAM: Camera = { pos: { x: 0, y: 0 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };
  const HALF = VIEW_H / 2;

  function rows(sprite: Sprite, scale: number, d: number): { top: number; bottom: number } {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    fb.depth.fill(100);
    drawSprites(fb, [{ x: d, y: 0, sprite, mirror: false, scale }], VIEW_CAM, () => [1, 1, 1]);
    let top = VIEW_H;
    let bottom = -1;
    for (let y = 0; y < VIEW_H; y++) {
      for (let x = 0; x < fb.w; x++) {
        if (fb.pixDist[y * fb.w + x]! <= 0) continue;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    return { top, bottom };
  }

  for (const k of ['soldier', 'dog', 'boss'] as const) {
    it(`${k} feet sit on the floor line`, () => {
      for (const view of ['front', 'side', 'back'] as const) {
        const stand = ART[k].views[view][0]!;
        for (const d of [2, 4, 7]) {
          const wallEnd = Math.ceil(HALF + VIEW_H / d / 2 - 0.5) - 1;
          expect(Math.abs(rows(stand, ENEMY_SCALE[k], d).bottom - wallEnd), `${view} d=${d}`).toBeLessThanOrEqual(1);
        }
      }
    });
  }

  it('the dog stays below the horizon and the boss below the ceiling line', () => {
    for (const d of [2, 4, 7]) {
      expect(rows(ART.dog.views.side[0]!, ENEMY_SCALE.dog, d).top).toBeGreaterThan(HALF);
      const ceiling = Math.ceil(HALF - VIEW_H / d / 2 - 0.5);
      expect(rows(ART.boss.views.front[0]!, ENEMY_SCALE.boss, d).top).toBeGreaterThanOrEqual(ceiling);
    }
  });
});
