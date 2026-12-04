import { describe, expect, it } from 'vitest';
import { LevelParseError, parseLevel } from '../../src/level/parse';
import type { LevelSource } from '../../src/level/types';

function src(grid: string[], overrides: Partial<LevelSource> = {}): LevelSource {
  return {
    id: 't',
    name: 'Test',
    grid,
    objects: [],
    player: { x: 1.5, y: 1.5, facing: 'E' },
    ...overrides,
  };
}

const LEGEND_GRID = ['#WSEA', '#.DB#', '#IP.#', '#####'];

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

describe('parseLevel', () => {
  it('parses legend chars', () => {
    const lvl = parseLevel(src(LEGEND_GRID));
    expect(lvl.width).toBe(5);
    expect(lvl.height).toBe(4);
    expect(lvl.tiles).toHaveLength(20);
    expect(lvl.tex).toHaveLength(20);
    const at = (x: number, y: number) => ({ t: lvl.tiles[y * 5 + x], tex: lvl.tex[y * 5 + x] });
    expect(at(0, 0)).toEqual({ t: 'wall', tex: 'concrete' });
    expect(at(1, 0)).toEqual({ t: 'wall', tex: 'wood' });
    expect(at(2, 0)).toEqual({ t: 'wall', tex: 'steel' });
    expect(at(3, 0)).toEqual({ t: 'elevator', tex: 'elevator' });
    expect(at(4, 0)).toEqual({ t: 'alarmSwitch', tex: 'alarmSwitch' });
    expect(at(1, 1).t).toBe('empty');
    expect(at(2, 1)).toEqual({ t: 'door', tex: 'door' });
    expect(at(3, 1)).toEqual({ t: 'brassDoor', tex: 'brassDoor' });
    expect(at(1, 2)).toEqual({ t: 'ironDoor', tex: 'ironDoor' });
    expect(at(2, 2)).toEqual({ t: 'pushwall', tex: 'concreteSecret' });
    expect(at(3, 2).t).toBe('empty');
  });

  it('rejects ragged rows', () => {
    const err = catchError(() => parseLevel(src(['#####', '#...', '#####'])));
    expect(err).toBeInstanceOf(LevelParseError);
  });

  it('rejects empty grid', () => {
    expect(() => parseLevel(src([]))).toThrow(LevelParseError);
  });

  it('rejects unknown char with coordinates', () => {
    const err = catchError(() => parseLevel(src(['#####', '#.?.#', '#####'])));
    expect(err).toBeInstanceOf(LevelParseError);
    const e = err as LevelParseError;
    expect(e.x).toBe(2);
    expect(e.y).toBe(1);
    expect(e.message).toContain('2');
    expect(e.message).toContain('1');
  });

  it('rejects open border', () => {
    const floor = catchError(() => parseLevel(src(['#####', '.....', '#####'])));
    expect(floor).toBeInstanceOf(LevelParseError);
    expect((floor as LevelParseError).x).toBe(0);
    expect((floor as LevelParseError).y).toBe(1);
    // openable tiles on the border are rejected too
    expect(() => parseLevel(src(['##D##', '#...#', '#####']))).toThrow(LevelParseError);
    expect(() => parseLevel(src(['#####', '#...#', '##P##']))).toThrow(LevelParseError);
  });

  it('rejects object inside wall', () => {
    const grid = ['#####', '#.#.#', '#####'];
    const inWall = src(grid, {
      objects: [{ type: 'pickup', kind: 'medkit', x: 2.5, y: 1.5 }],
    });
    const err = catchError(() => parseLevel(inWall));
    expect(err).toBeInstanceOf(LevelParseError);
    expect((err as LevelParseError).x).toBe(2);
    expect((err as LevelParseError).y).toBe(1);
    // lights count as objects
    expect(() =>
      parseLevel(
        src(grid, { objects: [{ type: 'light', x: 2.5, y: 1.5, color: 'warm', mode: 'steady' }] }),
      ),
    ).toThrow(LevelParseError);
    // player start in wall
    expect(() => parseLevel(src(grid, { player: { x: 2.5, y: 1.5, facing: 'N' } }))).toThrow(
      LevelParseError,
    );
    // out of grid
    expect(() =>
      parseLevel(src(grid, { objects: [{ type: 'pickup', kind: 'ammo', x: 9.5, y: 1.5 }] })),
    ).toThrow(LevelParseError);
  });

  it('accepts objects on empty tiles and does not mutate input', () => {
    const input = src(['#####', '#...#', '#####'], {
      objects: [{ type: 'enemy', kind: 'guard', x: 3.2, y: 1.7, facing: 'W' }],
    });
    const snapshot = JSON.stringify(input);
    const lvl = parseLevel(input);
    expect(lvl.source).toBe(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});
