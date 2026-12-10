import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { DecorSprite, Facing, LevelObject } from '../../src/level/types';
import { isBlockedTile, moveEnemyBy, movePlayerBy } from '../../src/sim/movement';
import { ENEMY_RADIUS, PLAYER_RADIUS } from '../../src/sim/tuning';
import type { World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step } from '../../src/sim/world';

const BIG = [
  '###########',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '###########',
];
const EPS = 1e-9;
/** Half the barrel footprint: 19 px * 0.01875 / 2. */
const BARREL_HALF = 0.35625 / 2;

const decor = (sprite: DecorSprite, x: number, y: number, facing?: Facing): LevelObject => ({
  type: 'decor',
  sprite,
  x,
  y,
  solid: true,
  ...(facing ? { facing } : {}),
});

function mk(objects: LevelObject[], grid = BIG, player = { x: 1, y: 1 }): World {
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'E' } }),
    1,
    DEFAULT_LOADOUT,
  );
}

/** Moves the player by (dx, dy) `n` times. */
function push(w: World, dx: number, dy: number, n = 120): void {
  for (let i = 0; i < n; i++) movePlayerBy(w, dx, dy);
}

describe('solid decor collides by its footprint (R15b2c-2)', () => {
  it('the player walks past a barrel inside the barrel tile, beside its footprint', () => {
    // 1-wide corridor; the barrel hugs the north wall (y 1.02..1.38), leaving 0.62 for a 0.5-wide player.
    const w = mk([decor('barrel', 3.5, 1.2)], ['#######', '#.....#', '#######'], { x: 1, y: 1 });
    movePlayerBy(w, 0, 0.25);
    expect(w.player.pos.y).toBe(1.75);
    for (let i = 0; i < 120; i++) step(w, { ...IDLE, forward: 1 });
    expect(w.player.pos.x).toBeGreaterThan(4.5);
    expect(w.player.pos.y).toBe(1.75);
  });

  it('isBlockedTile no longer reports a decor tile', () => {
    const w = mk([decor('barrel', 3.5, 1.5)], ['#######', '#.....#', '#######']);
    expect(isBlockedTile(w, 3, 1)).toBe(false);
  });

  it('stops the player exactly at the face, from each of the four sides', () => {
    const cx = 5.5;
    const cy = 3.5;
    const cases = [
      { from: { x: 2.5, y: cy }, d: [0.05, 0], axis: 'x', stop: cx - BARREL_HALF - PLAYER_RADIUS },
      { from: { x: 8.5, y: cy }, d: [-0.05, 0], axis: 'x', stop: cx + BARREL_HALF + PLAYER_RADIUS },
      { from: { x: cx, y: 1.5 }, d: [0, 0.05], axis: 'y', stop: cy - BARREL_HALF - PLAYER_RADIUS },
      { from: { x: cx, y: 6.5 }, d: [0, -0.05], axis: 'y', stop: cy + BARREL_HALF + PLAYER_RADIUS },
    ] as const;
    for (const c of cases) {
      const w = mk([decor('barrel', cx, cy)]);
      w.player.pos = { ...c.from };
      push(w, c.d[0], c.d[1]);
      expect(Math.abs(w.player.pos[c.axis] - c.stop), `${c.d}`).toBeLessThan(EPS);
      expect(w.player.pos[c.axis === 'x' ? 'y' : 'x']).toBe(c.from[c.axis === 'x' ? 'y' : 'x']);
    }
  });

  it('facing E/W swaps width and depth', () => {
    const cx = 5.5;
    const cy = 3.5;
    // Table facing E: depth 0.375 along x, width 0.6375 along y.
    const fromWest = mk([decor('table', cx, cy, 'E')]);
    fromWest.player.pos = { x: 2.5, y: cy };
    push(fromWest, 0.05, 0);
    expect(Math.abs(fromWest.player.pos.x - (cx - 0.375 / 2 - PLAYER_RADIUS))).toBeLessThan(EPS);

    const fromNorth = mk([decor('table', cx, cy, 'W')]);
    fromNorth.player.pos = { x: cx, y: 1.5 };
    push(fromNorth, 0, 0.05);
    expect(Math.abs(fromNorth.player.pos.y - (cy - 0.6375 / 2 - PLAYER_RADIUS))).toBeLessThan(EPS);

    // The same table facing S stops a westerner at the width instead.
    const south = mk([decor('table', cx, cy, 'S')]);
    south.player.pos = { x: 2.5, y: cy };
    push(south, 0.05, 0);
    expect(Math.abs(south.player.pos.x - (cx - 0.6375 / 2 - PLAYER_RADIUS))).toBeLessThan(EPS);
  });

  it('a footprint that crosses into the neighbour tile blocks there too', () => {
    // Bunk facing N centred at x 5.2: x 4.75..5.65, so it reaches into tile column 4.
    const w = mk([decor('bunk', 5.2, 3.5, 'N')]);
    // Player body x 4.3..4.8: only in tile column 4, overlapping the bunk's west end.
    w.player.pos = { x: 4.55, y: 1.5 };
    push(w, 0, 0.05);
    expect(Math.abs(w.player.pos.y - (3.5 - 0.45 / 2 - PLAYER_RADIUS))).toBeLessThan(EPS);
  });

  it('stops a moving enemy at the face', () => {
    const w = mk([decor('barrel', 5.5, 3.5), { type: 'enemy', kind: 'guard', x: 2.5, y: 3.5, facing: 'E' }], BIG, {
      x: 1,
      y: 6,
    });
    const e = w.enemies[0]!;
    for (let i = 0; i < 120; i++) moveEnemyBy(w, e, 0.05, 0);
    expect(Math.abs(e.pos.x - (5.5 - BARREL_HALF - ENEMY_RADIUS))).toBeLessThan(EPS);
    expect(e.pos.y).toBe(3.5);
  });

  it('sliding along a face keeps the parallel component of the move', () => {
    const cx = 5.5;
    const cy = 3.5;
    const w = mk([decor('barrel', cx, cy)]);
    const face = cx - BARREL_HALF - PLAYER_RADIUS;
    w.player.pos = { x: face - 0.01, y: cy - 0.1 };
    movePlayerBy(w, 0.05, 0.02);
    expect(Math.abs(w.player.pos.x - face)).toBeLessThan(EPS);
    expect(w.player.pos.y).toBeCloseTo(cy - 0.08, 12);
    // Flush against the face: the parallel part of a diagonal move goes through in full.
    movePlayerBy(w, 0.05, 0.02);
    expect(Math.abs(w.player.pos.x - face)).toBeLessThan(EPS);
    expect(w.player.pos.y).toBeCloseTo(cy - 0.06, 12);
    movePlayerBy(w, 0.05, -0.02);
    expect(w.player.pos.y).toBeCloseTo(cy - 0.08, 12);
    // Past the corner the body is free again.
    push(w, 0.05, 0.05, 40);
    expect(w.player.pos.x).toBeGreaterThan(cx + 1);
  });

  it('a body that starts overlapping is not trapped: it may move away but not deeper', () => {
    const cx = 5.5;
    const cy = 3.5;
    const w = mk([decor('barrel', cx, cy)]);
    const start = { x: cx - BARREL_HALF - PLAYER_RADIUS + 0.1, y: cy };
    w.player.pos = { ...start };
    movePlayerBy(w, 0.05, 0);
    expect(w.player.pos.x).toBe(start.x);
    movePlayerBy(w, -0.05, 0);
    expect(w.player.pos.x).toBeCloseTo(start.x - 0.05, 12);
    push(w, -0.05, 0, 10);
    expect(w.player.pos.x).toBeLessThan(start.x - 0.4);
  });
});
