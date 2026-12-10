import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../../src/level/parse';
import type { Facing, LevelObject } from '../../../src/level/types';
import { canSee, lineOfSight } from '../../../src/sim/ai/perception';
import { DOOR_PASSABLE_OPEN, VIEW_HALF_ANGLE, VIEW_RANGE } from '../../../src/sim/tuning';
import { DEFAULT_LOADOUT, createWorld } from '../../../src/sim/world';

const ROOM = ['##########', '#........#', '#........#', '#........#', '#........#', '##########'];
const DOOR = ['#########', '#...D...#', '#########'];

function mk(grid: string[], enemy: { x: number; y: number; facing: Facing }, player: { x: number; y: number }) {
  const objects: LevelObject[] = [{ type: 'enemy', kind: 'guard', ...enemy }];
  const w = createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { x: 1, y: 1, facing: 'E' } }),
    1,
    DEFAULT_LOADOUT,
  );
  w.player.pos = { ...player };
  return w;
}

describe('perception', () => {
  it('sees player in cone with LOS', () => {
    const w = mk(ROOM, { x: 2.5, y: 2.5, facing: 'E' }, { x: 7.5, y: 2.5 });
    expect(canSee(w, w.enemies[0]!)).toBe(true);
    // Off-axis but inside the cone.
    w.player.pos = { x: 6.5, y: 4.5 };
    expect(canSee(w, w.enemies[0]!)).toBe(true);
  });

  it('does not see behind', () => {
    const w = mk(ROOM, { x: 5.5, y: 2.5, facing: 'E' }, { x: 2.5, y: 2.5 });
    expect(canSee(w, w.enemies[0]!)).toBe(false);
  });

  it('cone edge is VIEW_HALF_ANGLE (60 degrees) either side of the facing', () => {
    expect(VIEW_HALF_ANGLE).toBeCloseTo((60 * Math.PI) / 180, 12);
    const w = mk(ROOM, { x: 2.5, y: 2.5, facing: 'E' }, { x: 0, y: 0 });
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      w.player.pos = { x: 2.5 + 1.5 * Math.cos(a), y: 2.5 + 1.5 * Math.sin(a) };
      return canSee(w, w.enemies[0]!);
    };
    expect(at(59)).toBe(true);
    expect(at(-59)).toBe(true);
    expect(at(61)).toBe(false);
    expect(at(-61)).toBe(false);
  });

  it('does not see through closed door', () => {
    const w = mk(DOOR, { x: 1.5, y: 1.5, facing: 'E' }, { x: 7.5, y: 1.5 });
    expect(canSee(w, w.enemies[0]!)).toBe(false);
    w.doors[0]!.open = 0.5;
    expect(canSee(w, w.enemies[0]!)).toBe(false);
    w.doors[0]!.open = DOOR_PASSABLE_OPEN - 0.01;
    expect(canSee(w, w.enemies[0]!)).toBe(false);
  });

  it('sees through open door', () => {
    const w = mk(DOOR, { x: 1.5, y: 1.5, facing: 'E' }, { x: 7.5, y: 1.5 });
    w.doors[0]!.open = 1;
    expect(canSee(w, w.enemies[0]!)).toBe(true);
    w.doors[0]!.open = DOOR_PASSABLE_OPEN;
    expect(canSee(w, w.enemies[0]!)).toBe(true);
  });

  it('walls block sight; range is VIEW_RANGE; dead enemies see nothing', () => {
    const wall = mk(['#########', '#...#...#', '#########'], { x: 1.5, y: 1.5, facing: 'E' }, { x: 7.5, y: 1.5 });
    expect(canSee(wall, wall.enemies[0]!)).toBe(false);

    const long = ['#'.repeat(26), `#${'.'.repeat(24)}#`, '#'.repeat(26)];
    const w = mk(long, { x: 1.5, y: 1.5, facing: 'E' }, { x: 1.5 + VIEW_RANGE - 0.5, y: 1.5 });
    expect(VIEW_RANGE).toBe(20);
    expect(canSee(w, w.enemies[0]!)).toBe(true);
    w.player.pos = { x: 1.5 + VIEW_RANGE + 0.5, y: 1.5 };
    expect(canSee(w, w.enemies[0]!)).toBe(false);

    w.player.pos = { x: 5.5, y: 1.5 };
    w.enemies[0]!.state = 'dead';
    expect(canSee(w, w.enemies[0]!)).toBe(false);
  });

  it('a moving pushwall blocks sight', () => {
    const w = mk(['#########', '#...P...#', '#########'], { x: 1.5, y: 1.5, facing: 'E' }, { x: 7.5, y: 1.5 });
    expect(canSee(w, w.enemies[0]!)).toBe(false);
    const pw = w.pushwalls[0]!;
    w.grid.setTile(4, 1, 'empty');
    pw.active = true;
    pw.dir = { x: 1, y: 0 };
    pw.offset = 0.5;
    expect(canSee(w, w.enemies[0]!)).toBe(false);
  });

  it('line of sight does not slip between two walls touching at a corner', () => {
    const grid = ['######', '#..#.#', '#.#..#', '#....#', '######'];
    const w = mk(grid, { x: 1.5, y: 3.5, facing: 'E' }, { x: 1.5, y: 3.5 });
    // An exact diagonal through the corner point (3, 2) shared by the walls (3,1) and (2,2).
    expect(lineOfSight(w, { x: 2.5, y: 1.5 }, { x: 3.5, y: 2.5 })).toBe(false);
  });
});
