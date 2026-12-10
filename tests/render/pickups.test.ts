import { describe, expect, it } from 'vitest';
import { ITEM_SIZE, buildItems } from '../../src/art/items';
import { buildEnemyArt } from '../../src/art/enemies';
import { PALETTE } from '../../src/art/palette';
import { parseLevel } from '../../src/level/parse';
import type { PickupKind } from '../../src/level/types';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { NOIR } from '../../src/render/lighting';
import { cameraFromPlayer } from '../../src/render/raycast';
import type { Camera } from '../../src/render/raycast';
import {
  ENEMY_SCALE,
  PICKUP_MIN_LIGHT,
  PICKUP_SCALE,
  drawSprites,
  pickupSpriteDraws,
  worldSpriteDraws,
} from '../../src/render/sprites';
import type { SpriteArt } from '../../src/render/sprites';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const KINDS: readonly PickupKind[] = ['medkit', 'ration', 'ammo', 'lmg', 'hmg', 'brassKey', 'ironKey'];
const ITEMS = buildItems();
const ART: SpriteArt = { ...buildEnemyArt(), items: ITEMS };
const CAM: Camera = { pos: { x: 0, y: 0 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };
const BRIGHT = (): [number, number, number] => [1, 1, 1];
const DARK = (): [number, number, number] => [0, 0, 0];
const HALF = VIEW_H / 2;

/** A long east-west room: the player at the west end looking east. */
function world(objects: Parameters<typeof parseLevel>[0]['objects']) {
  const level = parseLevel({
    id: 't',
    name: 'T',
    grid: ['############', '#..........#', '############'],
    objects,
    player: { x: 1.5, y: 1.5, facing: 'E' },
  });
  return createWorld(level, 1, DEFAULT_LOADOUT);
}

function freshFb() {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.depth.fill(100);
  return fb;
}

describe('pickupSpriteDraws', () => {
  it('draws one sprite per pickup that is not taken, at its position', () => {
    const w = world([
      { type: 'pickup', kind: 'medkit', x: 3.5, y: 1.5 },
      { type: 'pickup', kind: 'ammo', x: 5.5, y: 1.5 },
      { type: 'pickup', kind: 'brassKey', x: 7.5, y: 1.5 },
    ]);
    const cam = cameraFromPlayer(w.player);
    expect(pickupSpriteDraws(w, cam, ITEMS)).toHaveLength(3);
    w.pickups[1]!.taken = true;
    const draws = pickupSpriteDraws(w, cam, ITEMS);
    expect(draws.map((d) => d.sprite)).toEqual([ITEMS.medkit, ITEMS.brassKey]);
    expect(draws.map((d) => [d.x, d.y])).toEqual([
      [3.5, 1.5],
      [7.5, 1.5],
    ]);
    for (const d of draws) expect(d.mirror).toBe(false);
  });

  it('an enemy ammo drop uses the ammo sprite', () => {
    const w = world([]);
    w.pickups.push({ kind: 'ammo', pos: { x: 4.5, y: 1.5 }, taken: false, amount: 4 });
    const draws = pickupSpriteDraws(w, cameraFromPlayer(w.player), ITEMS);
    expect(draws).toHaveLength(1);
    expect(draws[0]!.sprite).toBe(ITEMS.ammo);
  });

  it('scales every kind so a sprite pixel is as large as a guard pixel', () => {
    const guardPx = ENEMY_SCALE.guard / 48;
    for (const k of KINDS) expect(PICKUP_SCALE[k] / ITEM_SIZE[k][1], k).toBeCloseTo(guardPx, 6);
    const w = world(KINDS.map((kind, i) => ({ type: 'pickup' as const, kind, x: 2.5 + i, y: 1.5 })));
    const draws = pickupSpriteDraws(w, cameraFromPlayer(w.player), ITEMS);
    draws.forEach((d, i) => expect(d.scale).toBe(PICKUP_SCALE[KINDS[i]!]));
  });

  it('every pickup sits with its bottom row on the floor line', () => {
    for (const k of KINDS) {
      for (const d of [1.5, 3, 6]) {
        const w = world([{ type: 'pickup', kind: k, x: 1.5 + d, y: 1.5 }]);
        const cam = cameraFromPlayer(w.player);
        const fb = freshFb();
        drawSprites(fb, pickupSpriteDraws(w, cam, ITEMS), cam, BRIGHT);
        let row = -1;
        for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < fb.w; x++) if (fb.pixDist[y * fb.w + x]! > 0) row = Math.max(row, y);
        // Same projection as walls: the floor meets a wall at this distance on row wallEnd.
        const wallEnd = Math.ceil(HALF + VIEW_H / d / 2 - 0.5) - 1;
        expect(Math.abs(row - wallEnd), `${k} at ${d}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('pickups are lit, with a floor above minSprite that is far from fullbright', () => {
    expect(PICKUP_MIN_LIGHT).toBeGreaterThan(NOIR.minSprite);
    expect(PICKUP_MIN_LIGHT).toBeLessThanOrEqual(0.4);
    const w = world([{ type: 'pickup', kind: 'medkit', x: 3.5, y: 1.5 }]);
    const cam = cameraFromPlayer(w.player);
    const draws = pickupSpriteDraws(w, cam, ITEMS);
    expect(draws[0]!.fullbright).not.toBe(true);
    const peak = (light: () => [number, number, number]): number => {
      const fb = freshFb();
      drawSprites(fb, draws, cam, light);
      let m = 0;
      for (const v of fb.rgb) m = Math.max(m, v);
      return m;
    };
    let brightest = 0;
    for (const p of ITEMS.medkit.px) if (p !== 0) brightest = Math.max(brightest, ...PALETTE[p]!);
    expect(peak(DARK)).toBeCloseTo((brightest / 255) * PICKUP_MIN_LIGHT, 5);
    expect(peak(BRIGHT)).toBeCloseTo(brightest / 255, 5);
  });
});

describe('drawSprites minLight', () => {
  it('a draw without minLight keeps the minSprite floor', () => {
    const sprite = { w: 4, h: 4, px: new Uint8Array(16).fill(18) };
    const fb = freshFb();
    drawSprites(fb, [{ x: 3, y: 0, sprite, mirror: false, scale: 1 }], CAM, DARK);
    const i = (HALF * fb.w + SCREEN_W / 2) * 3;
    expect(fb.rgb[i]).toBeCloseTo((PALETTE[18]![0] / 255) * NOIR.minSprite, 5);
    const lifted = freshFb();
    drawSprites(lifted, [{ x: 3, y: 0, sprite, mirror: false, scale: 1, minLight: 0.5 }], CAM, DARK);
    expect(lifted.rgb[i]).toBeCloseTo((PALETTE[18]![0] / 255) * 0.5, 5);
  });
});

describe('worldSpriteDraws', () => {
  it('returns enemies and untaken pickups in one list', () => {
    const w = world([
      { type: 'enemy', kind: 'guard', x: 6.5, y: 1.5, facing: 'W' },
      { type: 'pickup', kind: 'medkit', x: 3.5, y: 1.5 },
      { type: 'pickup', kind: 'ration', x: 8.5, y: 1.5 },
    ]);
    const cam = cameraFromPlayer(w.player);
    expect(worldSpriteDraws(w, cam, ART)).toHaveLength(3);
    w.pickups[0]!.taken = true;
    expect(worldSpriteDraws(w, cam, ART)).toHaveLength(2);
    // Art without items draws enemies only.
    expect(worldSpriteDraws(w, cam, buildEnemyArt())).toHaveLength(1);
  });

  it('enemies and pickups are sorted together far to near', () => {
    /** The perpendicular sprite depth written at the pickup's own screen position. */
    const depthAtPickup = (enemyX: number, pickupX: number): number => {
      const w = world([
        { type: 'enemy', kind: 'guard', x: enemyX, y: 1.5, facing: 'W' },
        { type: 'pickup', kind: 'medkit', x: pickupX, y: 1.5 },
      ]);
      const cam = cameraFromPlayer(w.player);
      const fb = freshFb();
      drawSprites(fb, worldSpriteDraws(w, cam, ART), cam, BRIGHT);
      // Two rows above the floor line of the pickup, centre column: inside the medkit box.
      const d = pickupX - 1.5;
      const y = Math.ceil(HALF + VIEW_H / d / 2 - 0.5) - 3;
      return fb.spriteDepth[y * fb.w + SCREEN_W / 2]!;
    };
    // Pickup in front of the guard: the pickup's pixels win.
    expect(depthAtPickup(6.5, 3.5)).toBeCloseTo(2, 5);
    // Guard in front of the pickup: his legs cover it.
    expect(depthAtPickup(3.0, 4.5)).toBeCloseTo(1.5, 5);
  });
});
