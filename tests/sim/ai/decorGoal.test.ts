import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../../src/core/math';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { triggerAlarm } from '../../../src/sim/alarm';
import { findPath } from '../../../src/sim/ai/pathfind';
import { startChase } from '../../../src/sim/ai/state';
import { ENEMY_RADIUS } from '../../../src/sim/tuning';
import type { World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step } from '../../../src/sim/world';

/** A room 1..7 x 1..6 with a sealed one-tile pocket at (1, 8) to hide the player in. */
const GRID = [
  '#########',
  '#.......#',
  '#.......#',
  '#.......#',
  '#.......#',
  '#.......#',
  '#.......#',
  '#########',
  '#.#######',
  '#########',
];
/** Table facing S in tile (4, 1): footprint x 4.18..4.82, y 1.3125..1.6875; free strip y 1.9375..2 for the player. */
const TABLE: LevelObject = { type: 'decor', sprite: 'table', x: 4.5, y: 1.5, solid: true, facing: 'S' };
/** A spot in front of the table, inside the table's tile. */
const BESIDE: Vec2 = { x: 4.5, y: 1.95 };
/** Where an enemy coming from the south stops against the table: its south face plus the enemy radius. */
const AT_FACE: Vec2 = { x: 4.5, y: 1.6875 + ENEMY_RADIUS };

function mk(kind: 'guard' | 'dog', player: Vec2 | 'pocket', at: Vec2 = { x: 4.5, y: 5.5 }, facing: 'N' | 'W' = 'N'): World {
  const w = createWorld(
    parseLevel({
      id: 't',
      name: 'T',
      grid: GRID,
      objects: [TABLE, { type: 'enemy', kind, x: at.x, y: at.y, facing }],
      player: { x: 1, y: 8, facing: 'S' },
    }),
    1,
    DEFAULT_LOADOUT,
  );
  if (player !== 'pocket') w.player.pos = { ...player };
  return w;
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
/** Gap between an enemy's square body and the table footprint: 0 when touching, negative when overlapping. */
const gapToTable = (p: Vec2) =>
  Math.max(4.18125 - (p.x + ENEMY_RADIUS), p.x - ENEMY_RADIUS - 4.81875, 1.3125 - (p.y + ENEMY_RADIUS), p.y - ENEMY_RADIUS - 1.6875);

describe('a goal tile blocked only by solid decor (fix round 1, I1)', () => {
  it('findPath ends in the decor tile when it is the goal, and still refuses a wall goal', () => {
    const w = mk('guard', 'pocket');
    const path = findPath(w, { x: 4.5, y: 5.5 }, BESIDE);
    expect(path).not.toBeNull();
    expect(path![path!.length - 1]).toEqual({ x: 4.5, y: 1.5 });
    // Only the goal may be a decor tile: every other node is plain floor.
    for (const n of path!.slice(0, -1)) expect(n).not.toEqual({ x: 4.5, y: 1.5 });
    expect(findPath(w, { x: 4.5, y: 5.5 }, { x: 4.5, y: 0.5 })).toBeNull();
    expect(findPath(w, { x: 4.5, y: 5.5 }, { x: 4.5, y: 7.5 })).toBeNull();
  });

  it('a dog reaches and bites a player standing in front of a table inside its tile, from the south or the east', () => {
    // Each dog starts facing the player, so it notices it at once.
    for (const [at, facing] of [
      [{ x: 4.5, y: 5.5 }, 'N'],
      [{ x: 7.5, y: 1.5 }, 'W'],
    ] as const) {
      const w = mk('dog', BESIDE, at, facing);
      const dog = w.enemies[0]!;
      let bitten = -1;
      for (let t = 0; t < 10 * 60 && bitten < 0; t++) {
        step(w, IDLE);
        if (w.player.health < 100) bitten = t;
      }
      expect(bitten, `${at.x},${at.y}`).toBeGreaterThan(0);
      expect(dist(dog.pos, w.player.pos)).toBeLessThanOrEqual(0.9 + 1e-9);
    }
  });

  it('a guard still attacks a player standing there', () => {
    const w = mk('guard', BESIDE);
    const g = w.enemies[0]!;
    let attacked = false;
    for (let t = 0; t < 10 * 60 && !attacked; t++) {
      step(w, IDLE);
      if (g.state === 'attack') attacked = true;
    }
    expect(attacked).toBe(true);
  });

  it('during the alarm, an enemy whose lastSeen lies in a decor tile walks up to the decor, then wanders', () => {
    const w = mk('guard', 'pocket');
    const g = w.enemies[0]!;
    g.lastSeen = { ...BESIDE };
    triggerAlarm(w);
    let wanderAt = -1;
    for (let t = 0; t < 15 * 60 && wanderAt < 0; t++) {
      step(w, IDLE);
      expect(g.state).toBe('search');
      if (g.wander !== undefined) wanderAt = t;
    }
    expect(wanderAt).toBeGreaterThan(0);
    // It walked the whole way: it stands against the table's face when the wander starts.
    expect(dist(g.pos, AT_FACE)).toBeLessThan(1e-6);
  });

  it('from the side the footprint stops it outside the decor tile; it still ends the walk there and wanders', () => {
    // From the east the table's half-width 0.31875 plus the enemy radius reaches past the tile border (x 5.12 > 5), so
    // the enemy never stands in the goal tile: the walk must end at the footprint, not loop on the same path.
    const w = mk('guard', 'pocket', { x: 7.5, y: 1.5 });
    const g = w.enemies[0]!;
    g.lastSeen = { ...BESIDE };
    triggerAlarm(w);
    let wanderAt = -1;
    for (let t = 0; t < 15 * 60 && wanderAt < 0; t++) {
      step(w, IDLE);
      if (g.wander !== undefined) wanderAt = t;
    }
    expect(wanderAt).toBeGreaterThan(0);
    expect(Math.floor(g.pos.x)).toBe(5);
    expect(Math.abs(gapToTable(g.pos))).toBeLessThan(1e-6);
  });

  it('a chase without sight towards a decor tile ends at the decor and turns into a search', () => {
    const w = mk('guard', 'pocket');
    const g = w.enemies[0]!;
    g.lastSeen = { ...BESIDE };
    startChase(g);
    let searchAt = -1;
    for (let t = 0; t < 15 * 60 && searchAt < 0; t++) {
      step(w, IDLE);
      if (g.state === 'search') searchAt = t;
    }
    expect(searchAt).toBeGreaterThan(0);
    expect(dist(g.pos, AT_FACE)).toBeLessThan(1e-6);
  });

  it('the same chase from the side, stopped outside the decor tile, also turns into a search', () => {
    const w = mk('guard', 'pocket', { x: 7.5, y: 1.5 });
    const g = w.enemies[0]!;
    g.lastSeen = { ...BESIDE };
    startChase(g);
    let searchAt = -1;
    for (let t = 0; t < 15 * 60 && searchAt < 0; t++) {
      step(w, IDLE);
      if (g.state === 'search') searchAt = t;
    }
    expect(searchAt).toBeGreaterThan(0);
    expect(Math.floor(g.pos.x)).toBe(5);
    expect(Math.abs(gapToTable(g.pos))).toBeLessThan(1e-6);
  });
});

describe('a chaser that sees a player beside decor gets within its range (fix round 2)', () => {
  const ROOM = ['#########', '#.......#', '#.......#', '#.......#', '#.......#', '#.......#', '#.......#', '#########'];

  /** Ticks until a dog first bites the player standing at `player`, or -1 within 15 s. */
  function biteTime(decor: LevelObject, player: Vec2, dog: Vec2, facing: 'N' | 'E' | 'S'): { t: number; d: number } {
    const w = createWorld(
      parseLevel({
        id: 't',
        name: 'T',
        grid: ROOM,
        objects: [decor, { type: 'enemy', kind: 'dog', x: dog.x, y: dog.y, facing }],
        player: { x: 1, y: 6, facing: 'S' },
      }),
      1,
      DEFAULT_LOADOUT,
    );
    w.player.pos = { ...player };
    for (let t = 0; t < 15 * 60; t++) {
      step(w, IDLE);
      if (w.player.health < 100) return { t, d: dist(w.enemies[0]!.pos, w.player.pos) };
    }
    return { t: -1, d: dist(w.enemies[0]!.pos, w.player.pos) };
  }

  it('a dog from the west bites a player at the far end of a table', () => {
    const r = biteTime(TABLE, { x: 4.95, y: 1.95 }, { x: 1.5, y: 1.5 }, 'E');
    expect(r.t).toBeGreaterThan(0);
    expect(r.d).toBeLessThanOrEqual(0.9 + 1e-9);
  });

  it('a dog from the west bites a player at the far end of a bunk', () => {
    const bunk: LevelObject = { type: 'decor', sprite: 'bunk', x: 4.5, y: 3.5, solid: true, facing: 'N' };
    const r = biteTime(bunk, { x: 4.95, y: 3.02 }, { x: 1.5, y: 3.5 }, 'E');
    expect(r.t).toBeGreaterThan(0);
    expect(r.d).toBeLessThanOrEqual(0.9 + 1e-9);
  });

  it('a dog from the north bites a player in the south strip of a barrel tile', () => {
    const barrel: LevelObject = { type: 'decor', sprite: 'barrel', x: 4.5, y: 3.5, solid: true };
    const r = biteTime(barrel, { x: 4.5, y: 3.93 }, { x: 4.5, y: 1.5 }, 'S');
    expect(r.t).toBeGreaterThan(0);
    expect(r.d).toBeLessThanOrEqual(0.9 + 1e-9);
  });
});
