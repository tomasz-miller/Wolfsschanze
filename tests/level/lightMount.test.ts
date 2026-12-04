import { describe, expect, it } from 'vitest';
import { LIGHT_MOUNT_MAX, lightMount } from '../../src/level/lightMount';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { validateLevel } from '../../src/level/validate';

const GRID = ['#######', '#.....#', '#.....E', '#.....#', '#######'];

function make(lights: { x: number; y: number }[]) {
  return parseLevel({
    id: 't',
    name: 'T',
    grid: GRID,
    objects: lights.map((l): LevelObject => ({ type: 'light', color: 'warm', mode: 'steady', ...l })),
    player: { x: 1.5, y: 1.5, facing: 'E' },
  });
}

const lightIssues = (lights: { x: number; y: number }[]) =>
  validateLevel(make(lights)).filter((i) => i.code === 'LIGHT_NOT_ON_WALL');

describe('lightMount', () => {
  it('LIGHT_MOUNT_MAX is 0.2 tiles', () => {
    expect(LIGHT_MOUNT_MAX).toBe(0.2);
  });

  it('finds the carrying face and its outward normal on all four sides', () => {
    const level = make([]);
    expect(lightMount(level, 2.5, 1.12)).toEqual({ nx: 0, ny: 1, dist: expect.closeTo(0.12, 9) });
    expect(lightMount(level, 1.5, 3.88)).toEqual({ nx: 0, ny: -1, dist: expect.closeTo(0.12, 9) });
    expect(lightMount(level, 1.12, 2.5)).toEqual({ nx: 1, ny: 0, dist: expect.closeTo(0.12, 9) });
    expect(lightMount(level, 5.88, 1.5)).toEqual({ nx: -1, ny: 0, dist: expect.closeTo(0.12, 9) });
  });

  it('picks the nearer face in a corner', () => {
    expect(lightMount(make([]), 1.1, 1.15)).toEqual({ nx: 1, ny: 0, dist: expect.closeTo(0.1, 9) });
  });

  it('elevator, alarm switch and pushwall tiles carry lamps, doors do not', () => {
    const level = parseLevel({
      id: 't',
      name: 'T',
      grid: ['#####', 'A.D.E', '##P##', '#####'],
      objects: [],
      player: { x: 1.5, y: 1.5, facing: 'E' },
    });
    expect(lightMount(level, 1.1, 1.5)).not.toBeNull(); // alarm switch to the west
    expect(lightMount(level, 3.9, 1.5)).not.toBeNull(); // elevator to the east
    expect(lightMount(level, 1.9, 1.5)).toBeNull(); // door to the east
    expect(lightMount(level, 3.1, 1.5)).toBeNull(); // door to the west
    const push = parseLevel({
      id: 't',
      name: 'T',
      grid: ['#####', '#..E#', '##P##', '#####'],
      objects: [],
      player: { x: 1.5, y: 1.5, facing: 'E' },
    });
    expect(lightMount(push, 2.5, 1.9)).toEqual({ nx: 0, ny: -1, dist: expect.closeTo(0.1, 9) });
  });

  it('null for a free-standing lamp, a lamp too far from the face, and a lamp inside a solid tile', () => {
    const level = make([]);
    expect(lightMount(level, 2.5, 1.5)).toBeNull();
    expect(lightMount(level, 2.5, 1.21)).toBeNull();
    expect(lightMount(level, 2.5, 1.2)).not.toBeNull();
    expect(lightMount(level, 0.5, 1.5)).toBeNull();
    expect(lightMount(level, -1, 9)).toBeNull();
  });
});

describe('validateLevel LIGHT_NOT_ON_WALL', () => {
  it('accepts lamps mounted on walls', () => {
    expect(validateLevel(make([{ x: 2.5, y: 1.12 }, { x: 1.12, y: 3.5 }, { x: 5.88, y: 1.5 }]))).toEqual([]);
  });

  it('reports each free-standing lamp with its tile, in object order', () => {
    const issues = lightIssues([{ x: 4.5, y: 3.5 }, { x: 2.5, y: 1.12 }, { x: 2.5, y: 1.5 }]);
    expect(issues.map((i) => [i.x, i.y])).toEqual([
      [4, 3],
      [2, 1],
    ]);
  });

  it('every TEST_LEVEL lamp is wall-mounted about 0.12 from its face', () => {
    const level = parseLevel(TEST_LEVEL);
    expect(validateLevel(level)).toEqual([]);
    const lights = TEST_LEVEL.objects.filter((o) => o.type === 'light');
    expect(lights.length).toBe(9);
    for (const l of lights) expect(lightMount(level, l.x, l.y)?.dist).toBeCloseTo(0.12, 6);
  });
});
