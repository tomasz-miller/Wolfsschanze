import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { ParsedLevel } from '../../src/level/parse';
import type { DecorSprite, LevelObject } from '../../src/level/types';
import { validateLevel } from '../../src/level/validate';

function make(grid: string[], player: { x: number; y: number }, objects: LevelObject[] = []): ParsedLevel {
  return parseLevel({ id: 't', name: 'Test', grid, objects, player: { x: player.x, y: player.y, facing: 'E' } });
}

const decor = (x: number, y: number, solid = true, sprite: DecorSprite = 'barrel'): LevelObject => ({
  type: 'decor',
  sprite,
  x,
  y,
  solid,
});

const codes = (l: ParsedLevel): string[] => validateLevel(l).map((i) => i.code);

describe('validateLevel: solid decor blocks reachability like the sim', () => {
  it('accepts solid decor beside the route and non-solid decor on it', () => {
    const level = make(['#######', '#.....#', '#....E#', '#######'], { x: 1.5, y: 1.5 }, [
      decor(3.5, 1.5, true, 'table'),
      decor(2.5, 2.5, false, 'bunk'),
    ]);
    expect(validateLevel(level)).toEqual([]);
  });

  it('EXIT_UNREACHABLE when solid decor plugs the only corridor', () => {
    const grid = ['#######', '#....E#', '#######'];
    expect(codes(make(grid, { x: 1.5, y: 1.5 }, [decor(3.5, 1.5)]))).toEqual(['EXIT_UNREACHABLE']);
    expect(codes(make(grid, { x: 1.5, y: 1.5 }, [decor(3.5, 1.5, false)]))).toEqual([]);
  });

  it('EXIT_UNREACHABLE when the tile in front of the elevator holds solid decor', () => {
    const level = make(['#####', '#..E#', '#####'], { x: 1.5, y: 1.5 }, [decor(2.5, 1.5)]);
    expect(codes(level)).toEqual(['EXIT_UNREACHABLE']);
  });

  it('a key behind solid decor does not open its door', () => {
    // The key sits in a dead end closed off by a locker, so the brass door never opens.
    const open = make(['#########', '#......E#', '#########'], { x: 3.5, y: 1.5 }, [
      { type: 'pickup', kind: 'brassKey', x: 1.5, y: 1.5 },
      decor(2.5, 1.5, true, 'locker'),
    ]);
    expect(validateLevel(open)).toEqual([]);
    const locked = make(['#########', '#....B.E#', '#########'], { x: 3.5, y: 1.5 }, [
      { type: 'pickup', kind: 'brassKey', x: 1.5, y: 1.5 },
      decor(2.5, 1.5, true, 'locker'),
    ]);
    expect(codes(locked)).toEqual(['EXIT_UNREACHABLE']);
  });

  it('SECRET_UNREACHABLE when solid decor seals off the pushwall', () => {
    const grid = ['######', '#E..P#', '######'];
    expect(codes(make(grid, { x: 2.5, y: 1.5 }, [decor(3.5, 1.5)]))).toEqual(['SECRET_UNREACHABLE']);
    expect(codes(make(grid, { x: 2.5, y: 1.5 }, [decor(3.5, 1.5, false)]))).toEqual([]);
  });

  it('PATROL_UNREACHABLE when solid decor cuts the patrol route', () => {
    const grid = ['#########', '#E......#', '#########'];
    const guard = (): LevelObject => ({
      type: 'enemy',
      kind: 'guard',
      x: 3.5,
      y: 1.5,
      facing: 'E',
      patrol: [{ x: 7.5, y: 1.5 }],
    });
    const blocked = validateLevel(make(grid, { x: 2.5, y: 1.5 }, [guard(), decor(5.5, 1.5)]));
    expect(blocked.map((i) => [i.code, i.x, i.y])).toEqual([['PATROL_UNREACHABLE', 7, 1]]);
    expect(codes(make(grid, { x: 2.5, y: 1.5 }, [guard(), decor(5.5, 1.5, false)]))).toEqual([]);
  });
});

describe('validateLevel: DECOR_INVALID', () => {
  const grid = ['#######', '#E....#', '###D###', '#.....#', '#######'];
  const player = { x: 2.5, y: 1.5 };
  type Found = [string, number | undefined, number | undefined][];
  const found = (level: ParsedLevel): Found =>
    validateLevel(level)
      .filter((i) => i.code === 'DECOR_INVALID')
      .map((i) => [i.code, i.x, i.y]);
  const invalid = (objects: LevelObject[]): Found => found(make(grid, player, objects));
  /**
   * parseLevel already throws for any object off an empty tile, so these levels are put together by hand: the
   * validator must not rely on the parser having run.
   */
  const unparsed = (objects: LevelObject[]): Found => {
    const level = make(grid, player);
    return found({ ...level, source: { ...level.source, objects } });
  };

  it('accepts decor on a free empty tile', () => {
    expect(validateLevel(make(grid, player, [decor(4.5, 1.5), decor(5.5, 3.5, false)]))).toEqual([]);
  });

  it('rejects decor on a wall tile, solid or not', () => {
    expect(unparsed([decor(0.5, 1.5)])).toEqual([['DECOR_INVALID', 0, 1]]);
    expect(unparsed([decor(0.5, 1.5, false)])).toEqual([['DECOR_INVALID', 0, 1]]);
  });

  it('rejects decor in a doorway', () => {
    expect(unparsed([decor(3.5, 2.5, false)])).toEqual([['DECOR_INVALID', 3, 2]]);
  });

  it('rejects decor on an elevator tile and outside the grid', () => {
    expect(unparsed([decor(1.5, 1.5)])).toEqual([['DECOR_INVALID', 1, 1]]);
    expect(unparsed([decor(9.5, 1.5)])).toEqual([['DECOR_INVALID', 9, 1]]);
    expect(unparsed([decor(2.5, -0.5)])).toEqual([['DECOR_INVALID', 2, -1]]);
  });

  it('rejects solid decor on the player spawn tile; non-solid is fine', () => {
    expect(invalid([decor(2.2, 1.8)])).toEqual([['DECOR_INVALID', 2, 1]]);
    expect(invalid([decor(2.2, 1.8, false)])).toEqual([]);
  });

  it('rejects solid decor on an enemy spawn tile; non-solid is fine', () => {
    const guard: LevelObject = { type: 'enemy', kind: 'guard', x: 4.5, y: 1.5, facing: 'W' };
    expect(invalid([guard, decor(4.5, 1.5)])).toEqual([['DECOR_INVALID', 4, 1]]);
    expect(invalid([decor(4.5, 1.5, false), guard])).toEqual([]);
  });

  it('rejects solid decor on a boss spawn tile', () => {
    const boss: LevelObject = {
      type: 'boss',
      id: 'ratzenhuber',
      x: 4.5,
      y: 1.5,
      facing: 'W',
      arena: { x0: 1, y0: 1, x1: 5, y1: 2 },
    };
    expect(invalid([boss, decor(4.5, 1.5)])).toEqual([['DECOR_INVALID', 4, 1]]);
  });

  it('rejects solid decor on a pickup tile; non-solid is fine', () => {
    const medkit: LevelObject = { type: 'pickup', kind: 'medkit', x: 5.5, y: 1.5 };
    expect(invalid([decor(5.3, 1.3), medkit])).toEqual([['DECOR_INVALID', 5, 1]]);
    expect(invalid([decor(5.3, 1.3, false), medkit])).toEqual([]);
  });

  it('rejects solid decor on a patrol waypoint tile; non-solid is fine', () => {
    const guard: LevelObject = {
      type: 'enemy',
      kind: 'guard',
      x: 4.5,
      y: 1.5,
      facing: 'W',
      patrol: [
        { x: 5.5, y: 1.5 },
        { x: 3.5, y: 1.5 },
      ],
    };
    expect(invalid([guard, decor(3.5, 1.5)])).toEqual([['DECOR_INVALID', 3, 1]]);
    expect(invalid([guard, decor(3.5, 1.5, false)])).toEqual([]);
  });

  it('reports one issue per offending decor object, in object order', () => {
    expect(unparsed([decor(0.5, 0.5), decor(4.5, 1.5), decor(2.5, 1.5)])).toEqual([
      ['DECOR_INVALID', 0, 0],
      ['DECOR_INVALID', 2, 1],
    ]);
  });
});

describe('validateLevel: DECOR_INVALID for a footprint that leaves its tile (fix round 1, I2)', () => {
  const grid = ['#######', '#E....#', '###D###', '#.....#', '#.....#', '#######'];
  const player = { x: 2.5, y: 1.5 };
  const bunk = (x: number, y: number, facing: 'N' | 'E', solid = true): LevelObject => ({
    type: 'decor',
    sprite: 'bunk',
    x,
    y,
    solid,
    facing,
  });
  const found = (objects: LevelObject[]) =>
    validateLevel(make(grid, player, objects))
      .filter((i) => i.code === 'DECOR_INVALID')
      .map((i) => [i.code, i.x, i.y]);

  it('rejects solid decor whose footprint reaches into a neighbouring tile', () => {
    // Bunk facing N: 0.9 along x, so centred at x 3.05 it spans 2.6..3.5, into column 2.
    expect(found([bunk(3.05, 3.5, 'N')])).toEqual([['DECOR_INVALID', 3, 3]]);
    // Facing E the 0.9 runs along y: centred at y 3.3 it spans 2.85..3.75, into row 2.
    expect(found([bunk(3.5, 3.3, 'E')])).toEqual([['DECOR_INVALID', 3, 3]]);
  });

  it('accepts a footprint whose edges lie exactly on the tile border, and any non-solid decor', () => {
    expect(found([bunk(3.45, 3.5, 'N')])).toEqual([]);
    expect(found([bunk(3.5, 3.45, 'E')])).toEqual([]);
    expect(found([bunk(3.05, 3.5, 'N', false)])).toEqual([]);
  });
});

describe('validateLevel: DECOR_INVALID on an alarm switch front tile (fix round 2)', () => {
  // Switch in the west wall of row 1; its front tile is (1, 1).
  const grid = ['#######', 'A.....#', '#....E#', '#######'];
  const player = { x: 4.5, y: 1.5 };
  const found = (objects: LevelObject[]) =>
    validateLevel(make(grid, player, objects))
      .filter((i) => i.code === 'DECOR_INVALID')
      .map((i) => [i.code, i.x, i.y]);

  it('rejects solid decor in front of an alarm switch; non-solid, or one tile further, is fine', () => {
    expect(found([decor(1.5, 1.5)])).toEqual([['DECOR_INVALID', 1, 1]]);
    expect(found([decor(1.5, 1.5, false)])).toEqual([]);
    expect(found([decor(2.5, 1.5)])).toEqual([]);
  });
});
