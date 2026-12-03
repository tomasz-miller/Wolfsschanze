import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { isBlockedTile, movePlayerBy } from '../../src/sim/movement';
import { isPassable } from '../../src/sim/doors';
import type { Command } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const USE: Command = { ...IDLE, use: true };

function hall(objects: LevelObject[] = []) {
  // player at (1,1) facing east; pushwall at (2,1); corridor (3,1),(4,1) behind it; wall at (5,1)
  const grid = ['#######', '#.P..##', '#######'];
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { x: 1, y: 1, facing: 'E' } }),
    1,
    DEFAULT_LOADOUT,
  );
}

function run(w: ReturnType<typeof createWorld>, n: number, cmd: Command = IDLE): void {
  for (let i = 0; i < n; i++) step(w, cmd);
}

describe('pushwalls', () => {
  it('pushwall moves two tiles and counts secret', () => {
    const w = hall();
    step(w, USE);
    expect(w.stats.secrets).toBe(1);
    expect(takeEvents(w)).toContainEqual({ t: 'pushwall', x: 2, y: 1 });
    expect(w.pushwalls[0]!.dir).toEqual({ x: 1, y: 0 });
    expect(w.pushwalls[0]!.active).toBe(true);
    expect(w.grid.tile(2, 1)).toBe('empty');
    run(w, 130);
    const p = w.pushwalls[0]!;
    expect(p.done).toBe(true);
    expect(p.active).toBe(false);
    expect(p.offset).toBe(2);
    expect(w.stats.secrets).toBe(1);
    // stop tile (4,1) is solid, origin walkable
    expect(w.grid.tile(4, 1)).toBe('pushwall');
    expect(isBlockedTile(w, 4, 1)).toBe(true);
    expect(isBlockedTile(w, 2, 1)).toBe(false);
    w.player.pos.x = 3.5;
    movePlayerBy(w, 2, 0);
    expect(w.player.pos.x).toBeCloseTo(4 - 0.25, 9);
    w.player.pos.x = 1.5;
    movePlayerBy(w, 1, 0);
    expect(w.player.pos.x).toBeGreaterThan(2.4);
  });

  it('moving block is impassable while active', () => {
    const w = hall();
    step(w, USE);
    run(w, 30); // offset ~0.5
    expect(isPassable(w, 2, 1)).toBe(false);
    expect(isPassable(w, 3, 1)).toBe(false);
    expect(isPassable(w, 4, 1)).toBe(true);
  });

  it('pushwall stops before occupied tile (player)', () => {
    const w = hall();
    step(w, USE);
    w.player.pos.x = 4.5; // player stands in second tile behind
    run(w, 130);
    const p = w.pushwalls[0]!;
    expect(p.done).toBe(true);
    expect(p.offset).toBe(1);
    expect(w.grid.tile(3, 1)).toBe('pushwall');
    expect(isBlockedTile(w, 3, 1)).toBe(true);
  });

  it('pushwall stops before occupied tile (enemy)', () => {
    const w = hall([{ type: 'enemy', kind: 'guard', x: 4.5, y: 1.5, facing: 'W' }]);
    step(w, USE);
    run(w, 130);
    expect(w.pushwalls[0]!.offset).toBe(1);
    expect(w.grid.tile(3, 1)).toBe('pushwall');
  });

  it('pushwall does not start if the tile behind is not free', () => {
    const w = createWorld(
      parseLevel({ id: 't', name: 'T', grid: ['#####', '#.P##', '#####'], objects: [], player: { x: 1, y: 1, facing: 'E' } }),
      1,
      DEFAULT_LOADOUT,
    );
    step(w, USE);
    expect(w.stats.secrets).toBe(0);
    expect(w.pushwalls[0]!.active).toBe(false);
    expect(w.grid.tile(2, 1)).toBe('pushwall');
    expect(takeEvents(w)).toEqual([]);
  });

  it('pushwall cannot be reused', () => {
    const w = hall();
    step(w, USE);
    run(w, 130);
    takeEvents(w);
    w.player.pos.x = 3.5;
    step(w, USE);
    expect(w.stats.secrets).toBe(1);
    expect(takeEvents(w)).toEqual([]);
    expect(w.grid.tile(4, 1)).toBe('pushwall');
    expect(w.pushwalls[0]!.done).toBe(true);
  });
});
