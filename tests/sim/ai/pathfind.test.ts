import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../../src/core/math';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { findPath } from '../../../src/sim/ai/pathfind';
import { DOOR_PASSABLE_OPEN, MAX_PATH_NODES } from '../../../src/sim/tuning';
import type { World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../../src/sim/world';

function mk(grid: string[], objects: LevelObject[] = []): World {
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { x: 1, y: 1, facing: 'E' } }),
    1,
    DEFAULT_LOADOUT,
  );
}

const tileOf = (p: Vec2) => [Math.floor(p.x), Math.floor(p.y)] as const;

/** Every node is a tile centre, consecutive nodes are 8-neighbours, no node is solid. */
function expectWellFormed(w: World, from: Vec2, path: Vec2[]): void {
  let [px, py] = tileOf(from);
  for (const n of path) {
    const [x, y] = tileOf(n);
    expect(n.x).toBe(x + 0.5);
    expect(n.y).toBe(y + 0.5);
    expect(Math.max(Math.abs(x - px), Math.abs(y - py))).toBe(1);
    expect(['empty', 'door', 'brassDoor', 'ironDoor']).toContain(w.grid.tile(x, y));
    px = x;
    py = y;
  }
}

function cost(from: Vec2, path: Vec2[]): number {
  let c = 0;
  let p = from;
  for (const n of path) {
    c += Math.hypot(n.x - p.x, n.y - p.y);
    p = n;
  }
  return c;
}

describe('findPath', () => {
  it('path around wall', () => {
    const w = mk(['#######', '#.....#', '####..#', '#.....#', '#######']);
    const from = { x: 1.5, y: 1.5 };
    const path = findPath(w, from, { x: 1.5, y: 3.5 });
    expect(path).not.toBeNull();
    expectWellFormed(w, from, path!);
    expect(path![path!.length - 1]).toEqual({ x: 1.5, y: 3.5 });
    // Shortest legal route: 3 east, 2 south, 3 west (the corners of the wall forbid diagonals).
    expect(path).toHaveLength(8);
  });

  it('uses diagonals in open space', () => {
    const w = mk(['######', '#....#', '#....#', '#....#', '#....#', '######']);
    const path = findPath(w, { x: 1.5, y: 1.5 }, { x: 4.5, y: 4.5 });
    expect(path).toEqual([
      { x: 2.5, y: 2.5 },
      { x: 3.5, y: 3.5 },
      { x: 4.5, y: 4.5 },
    ]);
  });

  it('no path through locked door', () => {
    const w = mk(['#########', '#...B...#', '#########']);
    expect(findPath(w, { x: 1.5, y: 1.5 }, { x: 7.5, y: 1.5 })).toBeNull();
    const iron = mk(['#########', '#...I...#', '#########']);
    iron.doors[0]!.open = 0.5;
    expect(findPath(iron, { x: 1.5, y: 1.5 }, { x: 7.5, y: 1.5 })).toBeNull();
  });

  it('a locked door that is open at least DOOR_PASSABLE_OPEN is passable', () => {
    const w = mk(['#########', '#...B...#', '#########']);
    w.doors[0]!.open = DOOR_PASSABLE_OPEN;
    const path = findPath(w, { x: 1.5, y: 1.5 }, { x: 7.5, y: 1.5 });
    expect(path).not.toBeNull();
    expect(path).toContainEqual({ x: 4.5, y: 1.5 });
  });

  it('an unlocked closed door is passable for planning', () => {
    const w = mk(['#########', '#...D...#', '#########']);
    expect(w.doors[0]!.state).toBe('closed');
    const path = findPath(w, { x: 1.5, y: 1.5 }, { x: 7.5, y: 1.5 });
    expect(path).toHaveLength(6);
    expect(path).toContainEqual({ x: 4.5, y: 1.5 });
  });

  it('no corner cutting', () => {
    const w = mk(['#####', '#...#', '#.#.#', '#...#', '#####']);
    const from = { x: 1.5, y: 1.5 };
    const path = findPath(w, from, { x: 3.5, y: 3.5 });
    expect(path).not.toBeNull();
    expectWellFormed(w, from, path!);
    let [px, py] = tileOf(from);
    for (const n of path!) {
      const [x, y] = tileOf(n);
      if (x !== px && y !== py) {
        expect(w.grid.tile(x, py)).toBe('empty');
        expect(w.grid.tile(px, y)).toBe('empty');
      }
      px = x;
      py = y;
    }
    expect(cost(from, path!)).toBeCloseTo(4);
  });

  it('solid decor is not walkable', () => {
    const w = mk(['#######', '#.....#', '#######'], [{ type: 'decor', sprite: 'barrel', x: 3.5, y: 1.5, solid: true }]);
    expect(findPath(w, { x: 1.5, y: 1.5 }, { x: 5.5, y: 1.5 })).toBeNull();
  });

  it('returns an empty path inside the goal tile and null for a solid goal', () => {
    const w = mk(['#####', '#...#', '#####']);
    expect(findPath(w, { x: 1.2, y: 1.7 }, { x: 1.5, y: 1.5 })).toEqual([]);
    expect(findPath(w, { x: 1.5, y: 1.5 }, { x: 4.5, y: 1.5 })).toBeNull();
  });

  it('gives up after maxNodes expansions (default MAX_PATH_NODES = 2000)', () => {
    expect(MAX_PATH_NODES).toBe(2000);
    const size = 60;
    const grid = ['#'.repeat(size)];
    for (let y = 1; y < size - 1; y++) grid.push(`#${'.'.repeat(size - 2)}#`);
    grid.push('#'.repeat(size));
    const w = mk(grid);
    const from = { x: 1.5, y: 1.5 };
    const to = { x: size - 2.5, y: size - 2.5 };
    expect(findPath(w, from, to)).not.toBeNull();
    expect(findPath(w, from, to, 10)).toBeNull();
    // Walling the goal in makes the search exhaust the whole open area; the cap stops it.
    w.grid.setTile(size - 3, size - 2, 'wall');
    w.grid.setTile(size - 2, size - 3, 'wall');
    w.grid.setTile(size - 3, size - 3, 'wall');
    expect(findPath(w, from, { x: size - 1.5, y: size - 1.5 })).toBeNull();
  });

  it('avoid marks one extra tile as blocked', () => {
    const w = mk(['#######', '#.....#', '#.....#', '#######']);
    const path = findPath(w, { x: 1.5, y: 1.5 }, { x: 5.5, y: 1.5 }, MAX_PATH_NODES, { x: 3, y: 1 });
    expect(path).not.toBeNull();
    expect(path).not.toContainEqual({ x: 3.5, y: 1.5 });
  });

  it('is deterministic', () => {
    const w = mk(['#########', '#.......#', '#.......#', '#.......#', '#########']);
    const a = findPath(w, { x: 1.5, y: 1.5 }, { x: 7.5, y: 3.5 });
    const b = findPath(w, { x: 1.5, y: 1.5 }, { x: 7.5, y: 3.5 });
    expect(a).toEqual(b);
  });

  it('an optional tile filter keeps every node inside it; other callers are unaffected (R16b)', () => {
    // An open room; the filter allows only rows 1..2, so the path may not dip into row 3.
    const w = mk(['#######', '#.....#', '#.###.#', '#.....#', '#######']);
    const from = { x: 1.5, y: 1.5 };
    const to = { x: 5.5, y: 1.5 };
    const rows12 = (_x: number, y: number) => y <= 2;
    const path = findPath(w, from, to, MAX_PATH_NODES, undefined, rows12);
    expect(path).not.toBeNull();
    for (const n of path!) expect(Math.floor(n.y)).toBeLessThanOrEqual(2);
    expect(findPath(w, from, to)).toEqual(path);
    // A goal outside the filter, or one reachable only through tiles outside it, is not found.
    expect(findPath(w, from, { x: 1.5, y: 3.5 }, MAX_PATH_NODES, undefined, rows12)).toBeNull();
    expect(findPath(w, from, { x: 3.5, y: 3.5 }, MAX_PATH_NODES, undefined, (x, y) => y <= 2 || x === 3)).toBeNull();
    expect(findPath(w, from, { x: 3.5, y: 3.5 })).not.toBeNull();
  });
});
