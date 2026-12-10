import { describe, expect, it } from 'vitest';
import { buildDecor } from '../../src/art/decor';
import { buildEnemyArt } from '../../src/art/enemies';
import { buildItems } from '../../src/art/items';
import { parseLevel } from '../../src/level/parse';
import type { DecorSprite } from '../../src/level/types';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { cameraFromPlayer } from '../../src/render/raycast';
import { DECOR_SCALE, decorSpriteDraws, drawSprites, worldSpriteDraws } from '../../src/render/sprites';
import type { SpriteArt } from '../../src/render/sprites';
import { buildTextures } from '../../src/render/textures';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const KINDS: readonly DecorSprite[] = ['table', 'barrel', 'locker', 'bunk'];
const DECOR = buildDecor();
const ART: SpriteArt = { ...buildEnemyArt(), items: buildItems(), decor: DECOR };
const BRIGHT = (): [number, number, number] => [1, 1, 1];
const HALF = VIEW_H / 2;

type Objects = Parameters<typeof parseLevel>[0]['objects'];

/** A long east-west room: the player at the west end looking east. */
function world(objects: Objects) {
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

describe('decorSpriteDraws', () => {
  it('draws one sprite per decor object at its position, solid or not, lit like any sprite', () => {
    const w = world([
      { type: 'decor', sprite: 'table', x: 3.5, y: 1.5, solid: true, facing: 'W' },
      { type: 'pickup', kind: 'medkit', x: 4.5, y: 1.5 },
      { type: 'decor', sprite: 'barrel', x: 5.25, y: 1.4, solid: false, facing: 'W' },
      { type: 'decor', sprite: 'locker', x: 7.5, y: 1.5, solid: true, facing: 'W' },
      { type: 'decor', sprite: 'bunk', x: 9.5, y: 1.5, solid: true, facing: 'W' },
    ]);
    // Everything faces west, towards the camera, so every object shows its front.
    const draws = decorSpriteDraws(w, cameraFromPlayer(w.player), DECOR);
    expect(draws.map((d) => d.sprite)).toEqual([DECOR.table.front, DECOR.barrel, DECOR.locker.front, DECOR.bunk.front]);
    expect(draws.map((d) => [d.x, d.y])).toEqual([
      [3.5, 1.5],
      [5.25, 1.4],
      [7.5, 1.5],
      [9.5, 1.5],
    ]);
    expect(draws.map((d) => d.scale)).toEqual(KINDS.map((k) => DECOR_SCALE[k]));
    for (const d of draws) {
      expect(d.mirror).toBe(false);
      // Furniture sits in the noir light like the walls: the default minSprite floor, never fullbright.
      expect(d.minLight).toBeUndefined();
      expect(d.fullbright).not.toBe(true);
    }
  });

  it('every decor kind stands with its bottom row on the floor line, in every view', () => {
    for (const k of KINDS) {
      // Seen from the west: W shows the front, E the back, N and S the two sides.
      for (const facing of ['W', 'E', 'N', 'S'] as const) {
        for (const d of [1.5, 3, 6]) {
          const w = world([{ type: 'decor', sprite: k, x: 1.5 + d, y: 1.5, solid: true, facing }]);
          const cam = cameraFromPlayer(w.player);
          const fb = freshFb();
          drawSprites(fb, decorSpriteDraws(w, cam, DECOR), cam, BRIGHT);
          let row = -1;
          for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < fb.w; x++) if (fb.pixDist[y * fb.w + x]! > 0) row = Math.max(row, y);
          // Same projection as walls: the floor meets a wall at this distance on row wallEnd.
          const wallEnd = Math.ceil(HALF + VIEW_H / d / 2 - 0.5) - 1;
          expect(Math.abs(row - wallEnd), `${k} facing ${facing} at ${d}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  describe('views (R15b2b)', () => {
    const DIRECTIONAL = ['table', 'locker', 'bunk'] as const;
    type Facing = 'N' | 'E' | 'S' | 'W';
    /** Unit steps (y grows south). */
    const STEP: Record<Facing, readonly [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
    const OPPOSITE: Record<Facing, Facing> = { N: 'S', E: 'W', S: 'N', W: 'E' };
    /** The facing a quarter turn clockwise on the map (N -> E -> S -> W). */
    const CLOCKWISE: Record<Facing, Facing> = { N: 'E', E: 'S', S: 'W', W: 'N' };

    /** The draw of one decor object in the middle of an open room, with the camera 2 tiles from it on side `from`. */
    function seen(sprite: DecorSprite, facing: Facing | undefined, from: Facing, off: readonly [number, number] = [0, 0]) {
      const level = parseLevel({
        id: 't',
        name: 'T',
        grid: ['#######', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#######'],
        objects: [facing ? { type: 'decor', sprite, x: 3.5, y: 3.5, solid: true, facing } : { type: 'decor', sprite, x: 3.5, y: 3.5, solid: true }],
        player: { x: 1.5, y: 1.5, facing: 'E' },
      });
      const w = createWorld(level, 1, DEFAULT_LOADOUT);
      w.player.pos = { x: 3.5 + 2 * STEP[from][0] + off[0], y: 3.5 + 2 * STEP[from][1] + off[1] };
      const draws = decorSpriteDraws(w, cameraFromPlayer(w.player), DECOR);
      expect(draws).toHaveLength(1);
      return draws[0]!;
    }

    it('shows the front to a camera in front and the back to a camera behind, never mirrored', () => {
      for (const k of DIRECTIONAL) {
        for (const f of ['N', 'E', 'S', 'W'] as const) {
          const front = seen(k, f, f);
          expect(front.sprite, `${k} ${f} front`).toBe(DECOR[k].front);
          expect(front.mirror, `${k} ${f} front`).toBe(false);
          const back = seen(k, f, OPPOSITE[f]);
          expect(back.sprite, `${k} ${f} back`).toBe(DECOR[k].back);
          expect(back.mirror, `${k} ${f} back`).toBe(false);
        }
      }
    });

    it('shows the side to a camera beside it: as drawn from one side, mirrored from the other', () => {
      for (const k of DIRECTIONAL) {
        for (const f of ['N', 'E', 'S', 'W'] as const) {
          // The side sprite is drawn with the object's front towards screen-right, which is how it looks from the
          // side a quarter turn clockwise of its facing (facing S, camera in the west looking east: south is right).
          const drawn = seen(k, f, CLOCKWISE[f]);
          expect(drawn.sprite, `${k} ${f}`).toBe(DECOR[k].side);
          expect(drawn.mirror, `${k} ${f}`).toBe(false);
          const other = seen(k, f, OPPOSITE[CLOCKWISE[f]]);
          expect(other.sprite, `${k} ${f}`).toBe(DECOR[k].side);
          expect(other.mirror, `${k} ${f}`).toBe(true);
        }
      }
    });

    it('snaps between views at 45 degrees, like pickView', () => {
      // Facing S, camera 2 tiles south: front until the camera is more than 2 tiles to the side.
      expect(seen('locker', 'S', 'S', [1.9, 0]).sprite).toBe(DECOR.locker.front);
      expect(seen('locker', 'S', 'S', [2.1, 0]).sprite).toBe(DECOR.locker.side);
      expect(seen('locker', 'S', 'S', [2.1, 0]).mirror).toBe(true);
      expect(seen('locker', 'S', 'S', [-2.1, 0]).mirror).toBe(false);
    });

    it('a decor object without a facing faces south', () => {
      for (const k of DIRECTIONAL) {
        for (const from of ['N', 'E', 'S', 'W'] as const) {
          const d = seen(k, undefined, from);
          const s = seen(k, 'S', from);
          expect(d.sprite, `${k} from ${from}`).toBe(s.sprite);
          expect(d.mirror, `${k} from ${from}`).toBe(s.mirror);
        }
        expect(seen(k, undefined, 'S').sprite, k).toBe(DECOR[k].front);
        expect(seen(k, undefined, 'N').sprite, k).toBe(DECOR[k].back);
      }
    });

    it('the barrel is the same unmirrored sprite from every side', () => {
      for (const f of [undefined, 'N', 'E', 'S', 'W'] as const) {
        for (const from of ['N', 'E', 'S', 'W'] as const) {
          const d = seen('barrel', f, from);
          expect(d.sprite).toBe(DECOR.barrel);
          expect(d.mirror).toBe(false);
        }
      }
    });

    it('every view of an object is drawn at the same height', () => {
      for (const k of DIRECTIONAL) {
        for (const from of ['N', 'E', 'S', 'W'] as const) expect(seen(k, 'S', from).scale, k).toBe(DECOR_SCALE[k]);
      }
    });
  });
});

describe('worldSpriteDraws with decor', () => {
  it('returns enemies, pickups and decor in one list', () => {
    const w = world([
      { type: 'enemy', kind: 'guard', x: 6.5, y: 1.5, facing: 'W' },
      { type: 'pickup', kind: 'medkit', x: 3.5, y: 1.5 },
      { type: 'decor', sprite: 'barrel', x: 8.5, y: 1.5, solid: true },
    ]);
    const cam = cameraFromPlayer(w.player);
    expect(worldSpriteDraws(w, cam, ART)).toHaveLength(3);
    // Art without decor draws no decor.
    expect(worldSpriteDraws(w, cam, { ...buildEnemyArt(), items: buildItems() })).toHaveLength(2);
  });

  it('decor is sorted together with enemies and pickups, far to near', () => {
    /** Sprite depth at the centre column, `up` rows above the floor line of something `d` tiles away. */
    const depthAt = (objects: Objects, d: number, up: number): number => {
      const w = world(objects);
      const cam = cameraFromPlayer(w.player);
      const fb = freshFb();
      drawSprites(fb, worldSpriteDraws(w, cam, ART), cam, BRIGHT);
      const y = Math.ceil(HALF + VIEW_H / d / 2 - 0.5) - 1 - up;
      return fb.spriteDepth[y * fb.w + SCREEN_W / 2]!;
    };
    const guard = (x: number): Objects[number] => ({ type: 'enemy', kind: 'guard', x, y: 1.5, facing: 'W' });
    const barrel = (x: number): Objects[number] => ({ type: 'decor', sprite: 'barrel', x, y: 1.5, solid: true });
    const medkit = (x: number): Objects[number] => ({ type: 'pickup', kind: 'medkit', x, y: 1.5 });
    // Barrel 2 tiles away in front of a guard: the barrel's body wins on its own rows.
    expect(depthAt([guard(6.5), barrel(3.5)], 2, 6)).toBeCloseTo(2, 5);
    // Guard in front of the barrel: he covers it.
    expect(depthAt([barrel(4.5), guard(3.0)], 3, 6)).toBeCloseTo(1.5, 5);
    // Medkit in front of a barrel wins; a barrel in front of a medkit covers it.
    expect(depthAt([barrel(5.5), medkit(3.5)], 2, 2)).toBeCloseTo(2, 5);
    expect(depthAt([medkit(4.5), barrel(3.5)], 3, 2)).toBeCloseTo(2, 5);
  });
});

describe('renderView with items and decor', () => {
  /** A lit room; the player at the west end looks east at whatever stands 2 tiles away on the centre line. */
  function frame(objects: Objects) {
    const level = parseLevel({
      id: 't',
      name: 'T',
      grid: ['########', '#......#', '#......#', '#......#', '########'],
      objects: [{ type: 'light', x: 3.5, y: 1.12, color: 'warm', mode: 'steady' }, ...objects],
      player: { x: 1.5, y: 2.5, facing: 'E' },
    });
    const w = createWorld(level, 1, DEFAULT_LOADOUT);
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    renderView(fb, w, buildTextures(1), bakeLighting(level), 0, [], 1, ART);
    return fb;
  }

  /** Output pixels of the view rows that differ from the empty room. */
  function changed(objects: Objects): { n: number; x0: number; x1: number; y0: number; y1: number } {
    const base = frame([]);
    const fb = frame(objects);
    const box = { n: 0, x0: SCREEN_W, x1: -1, y0: VIEW_H, y1: -1 };
    for (let y = 0; y < VIEW_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        if (fb.out[y * SCREEN_W + x] === base.out[y * SCREEN_W + x]) continue;
        box.n++;
        box.x0 = Math.min(box.x0, x);
        box.x1 = Math.max(box.x1, x);
        box.y0 = Math.min(box.y0, y);
        box.y1 = Math.max(box.y1, y);
      }
    }
    return box;
  }

  it('draws a pickup through the whole frame pipeline', () => {
    const box = changed([{ type: 'pickup', kind: 'medkit', x: 3.5, y: 2.5 }]);
    expect(box.n).toBeGreaterThan(20);
    // Around the screen centre, below the horizon, down to the floor line 2 tiles away (row 119).
    expect(box.x0).toBeGreaterThan(SCREEN_W / 2 - 30);
    expect(box.x1).toBeLessThan(SCREEN_W / 2 + 30);
    expect(box.y0).toBeGreaterThan(HALF);
    expect(box.y1).toBeLessThanOrEqual(120);
  });

  it('draws a decor object through the whole frame pipeline', () => {
    const box = changed([{ type: 'decor', sprite: 'locker', x: 3.5, y: 2.5, solid: true }]);
    expect(box.n).toBeGreaterThan(400);
    expect(box.x0).toBeGreaterThan(SCREEN_W / 2 - 40);
    expect(box.x1).toBeLessThan(SCREEN_W / 2 + 40);
    // A locker is taller than the eye line: it reaches above the horizon and stands on the floor line.
    expect(box.y0).toBeLessThan(HALF - 20);
    expect(box.y1).toBeGreaterThanOrEqual(117);
    expect(box.y1).toBeLessThanOrEqual(120);
  });
});
