import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { ParsedLevel } from '../../src/level/parse';
import type { Facing, LevelObject } from '../../src/level/types';
import { validateLevel } from '../../src/level/validate';

function make(
  grid: string[],
  player: { x: number; y: number; facing?: Facing },
  objects: LevelObject[] = [],
): ParsedLevel {
  return parseLevel({
    id: 't',
    name: 'Test',
    grid,
    objects,
    player: { x: player.x, y: player.y, facing: player.facing ?? 'E' },
  });
}

const codes = (l: ParsedLevel): string[] => validateLevel(l).map((i) => i.code);

describe('validateLevel', () => {
  it('returns no issues for a valid level (keys before their doors, exit reachable)', () => {
    const level = make(
      ['#########', '#.D.B..E#', '#########'],
      { x: 1.5, y: 1.5 },
      [{ type: 'pickup', kind: 'brassKey', x: 3.5, y: 1.5 }],
    );
    expect(validateLevel(level)).toEqual([]);
  });

  it('accepts a reachable pushwall', () => {
    const level = make(['#####', '#E.P#', '#####'], { x: 2.5, y: 1.5 });
    expect(validateLevel(level)).toEqual([]);
  });

  it('NO_EXIT when there is no elevator tile', () => {
    const level = make(['#####', '#...#', '#####'], { x: 1.5, y: 1.5 });
    expect(codes(level)).toEqual(['NO_EXIT']);
  });

  it('EXIT_UNREACHABLE when no reachable tile touches an elevator', () => {
    const level = make(['#######', '#.#.E.#', '#######'], { x: 1.5, y: 1.5 });
    expect(codes(level)).toEqual(['EXIT_UNREACHABLE']);
  });

  it('EXIT_UNREACHABLE when the exit is only behind a door whose key is missing', () => {
    const level = make(['#######', '#.B.E.#', '#######'], { x: 1.5, y: 1.5 });
    expect(codes(level)).toEqual(['EXIT_UNREACHABLE']);
  });

  it('KEY_BEHIND_OWN_DOOR when a brass key lies behind a brass door', () => {
    const level = make(
      ['#####', '#.B.#', '#E###'],
      { x: 1.5, y: 1.5 },
      [{ type: 'pickup', kind: 'brassKey', x: 3.5, y: 1.5 }],
    );
    expect(validateLevel(level)).toEqual([
      expect.objectContaining({ code: 'KEY_BEHIND_OWN_DOOR', x: 3, y: 1 }),
    ]);
  });

  it('KEY_BEHIND_OWN_DOOR for an iron key behind an iron door', () => {
    const level = make(
      ['#####', '#.I.#', '#E###'],
      { x: 1.5, y: 1.5 },
      [{ type: 'pickup', kind: 'ironKey', x: 3.5, y: 1.5 }],
    );
    expect(validateLevel(level)).toEqual([
      expect.objectContaining({ code: 'KEY_BEHIND_OWN_DOOR', x: 3, y: 1 }),
    ]);
  });

  it('a chain brass key -> brass door -> iron key -> iron door is solvable', () => {
    const level = make(
      ['###########', '#.B.I.E...#', '###########'],
      { x: 1.5, y: 1.5 },
      [
        { type: 'pickup', kind: 'brassKey', x: 1.5, y: 1.5 },
        { type: 'pickup', kind: 'ironKey', x: 3.5, y: 1.5 },
      ],
    );
    expect(validateLevel(level)).toEqual([]);
  });

  it('SECRET_UNREACHABLE when a pushwall has no reachable neighbour', () => {
    const level = make(['#####', '#E.##', '###P#', '#####'], { x: 2.5, y: 1.5 });
    expect(validateLevel(level)).toEqual([
      expect.objectContaining({ code: 'SECRET_UNREACHABLE', x: 3, y: 2 }),
    ]);
  });

  describe('BOSS_ARENA_INVALID', () => {
    const grid = ['#########', '#.......#', '#.......#', '#.....E.#', '#########'];
    const boss = (arena: { x0: number; y0: number; x1: number; y1: number }): LevelObject => ({
      type: 'boss',
      id: 'ratzenhuber',
      x: 4.5,
      y: 2.5,
      facing: 'W',
      arena,
    });

    it('accepts a boss inside its arena (inclusive bounds)', () => {
      const level = make(grid, { x: 1.5, y: 1.5 }, [boss({ x0: 4, y0: 2, x1: 4, y1: 2 })]);
      expect(validateLevel(level)).toEqual([]);
    });

    it('rejects an arena outside the grid', () => {
      const level = make(grid, { x: 1.5, y: 1.5 }, [boss({ x0: 3, y0: 1, x1: 9, y1: 3 })]);
      expect(codes(level)).toEqual(['BOSS_ARENA_INVALID']);
    });

    it('rejects an inverted arena (x0 > x1)', () => {
      const level = make(grid, { x: 1.5, y: 1.5 }, [boss({ x0: 6, y0: 1, x1: 3, y1: 3 })]);
      expect(codes(level)).toEqual(['BOSS_ARENA_INVALID']);
    });

    it('rejects an inverted arena (y0 > y1)', () => {
      const level = make(grid, { x: 1.5, y: 1.5 }, [boss({ x0: 3, y0: 3, x1: 6, y1: 1 })]);
      expect(codes(level)).toEqual(['BOSS_ARENA_INVALID']);
    });

    it('rejects a boss standing outside its arena', () => {
      const level = make(grid, { x: 1.5, y: 1.5 }, [boss({ x0: 5, y0: 1, x1: 7, y1: 3 })]);
      expect(codes(level)).toEqual(['BOSS_ARENA_INVALID']);
    });
  });

  describe('PATROL_UNREACHABLE', () => {
    const grid = ['#########', '#E.D.B..#', '#########'];
    const guard = (patrol: { x: number; y: number }[]): LevelObject => ({
      type: 'enemy',
      kind: 'guard',
      x: 2.5,
      y: 1.5,
      facing: 'E',
      patrol,
    });

    it('accepts waypoints reachable through empty and door tiles', () => {
      const level = make(grid, { x: 2.5, y: 1.5 }, [guard([{ x: 4.5, y: 1.5 }, { x: 2.5, y: 1.5 }])]);
      expect(validateLevel(level)).toEqual([]);
    });

    it('flags a waypoint behind a locked door and a waypoint on a non-empty tile', () => {
      const level = make(grid, { x: 2.5, y: 1.5 }, [
        guard([
          { x: 4.5, y: 1.5 },
          { x: 6.5, y: 1.5 },
          { x: 5.5, y: 1.5 },
        ]),
      ]);
      expect(validateLevel(level)).toEqual([
        expect.objectContaining({ code: 'PATROL_UNREACHABLE', x: 6, y: 1 }),
        expect.objectContaining({ code: 'PATROL_UNREACHABLE', x: 5, y: 1 }),
      ]);
    });

    it('flags a waypoint behind a pushwall (enemies cannot pass secrets)', () => {
      const level = make(['#######', '#E.P..#', '#######'], { x: 2.5, y: 1.5 }, [
        { type: 'enemy', kind: 'dog', x: 2.5, y: 1.5, facing: 'E', patrol: [{ x: 4.5, y: 1.5 }] },
      ]);
      expect(validateLevel(level)).toEqual([
        expect.objectContaining({ code: 'PATROL_UNREACHABLE', x: 4, y: 1 }),
      ]);
    });

    it('flags a waypoint outside the grid', () => {
      const level = make(grid, { x: 2.5, y: 1.5 }, [guard([{ x: 20.5, y: 1.5 }])]);
      expect(codes(level)).toEqual(['PATROL_UNREACHABLE']);
    });
  });

  it('reports all issues, in a deterministic order, without mutating the level', () => {
    const level = make(['#####', '#...#', '#.P.#', '#####'], { x: 1.5, y: 1.5 }, [
      { type: 'pickup', kind: 'brassKey', x: 1.5, y: 2.5 },
    ]);
    const snapshot = JSON.stringify(level);
    const first = validateLevel(level);
    expect(first.map((i) => i.code)).toEqual(['NO_EXIT']);
    expect(validateLevel(level)).toEqual(first);
    expect(JSON.stringify(level)).toBe(snapshot);

    const multi = make(['#######', '#.B.#.#', '#.###P#', '#######'], { x: 1.5, y: 1.5 }, [
      { type: 'pickup', kind: 'brassKey', x: 3.5, y: 1.5 },
    ]);
    expect(codes(multi)).toEqual(['NO_EXIT', 'KEY_BEHIND_OWN_DOOR', 'SECRET_UNREACHABLE']);
  });

  it('unframed door reported', () => {
    const level = make(['######', '#.D.E#', '#....#', '######'], { x: 1.5, y: 1.5 });
    expect(validateLevel(level)).toEqual([expect.objectContaining({ code: 'DOOR_NOT_FRAMED', x: 2, y: 1 })]);
  });

  it('framed door passes', () => {
    const ew = make(['#####', '#.D.E', '#####'], { x: 1.5, y: 1.5 });
    expect(validateLevel(ew)).toEqual([]);
    const ns = make(['###', '#.#', '#B#', '#.#', '#E#', '###'], { x: 1.5, y: 1.5 }, [
      { type: 'pickup', kind: 'brassKey', x: 1.5, y: 1.5 },
    ]);
    expect(validateLevel(ns)).toEqual([]);
  });

  it('pushwall is not a door frame', () => {
    const level = make(['#####', '#.D.#', '##P##', '#.E.#', '#####'], { x: 1.5, y: 1.5 });
    expect(codes(level)).toEqual(['DOOR_NOT_FRAMED']);
  });
});
