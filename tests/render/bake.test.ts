import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import { LIGHT_RADIUS, SUB, bakeLighting } from '../../src/render/bake';
import { levelOf } from './helpers';

const TWO_ROOMS = ['#########', '#...#...#', '#########'];

function cellIndex(width: number, wx: number, wy: number): number {
  return Math.floor(wy * SUB) * width * SUB + Math.floor(wx * SUB);
}

describe('bakeLighting floor visibility', () => {
  it('wall blocks floor visibility', () => {
    const level = levelOf(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const baked = bakeLighting(level);
    expect(baked.floorVis[0]![cellIndex(level.width, 6.5, 1.5)]).toBe(0);
  });

  it('open line gives visibility', () => {
    const level = levelOf(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const baked = bakeLighting(level);
    expect(baked.floorVis[0]![cellIndex(level.width, 3.5, 1.5)]).toBe(1);
    expect(baked.floorVis[0]![cellIndex(level.width, 2.5, 1.5)]).toBe(1);
  });

  it('assigns sequential ids and bakes colours and flags', () => {
    const level = parseLevel({
      id: 't',
      name: 'T',
      grid: TWO_ROOMS,
      objects: [
        { type: 'light', x: 1.5, y: 1.5, color: 'warm', mode: 'steady' },
        { type: 'light', x: 6.5, y: 1.5, color: 'red', mode: 'flicker', alarmOnly: true },
      ],
      player: { x: 2.5, y: 1.5, facing: 'E' },
    });
    const baked = bakeLighting(level);
    expect(baked.lights.map((l) => l.id)).toEqual([0, 1]);
    expect(baked.lights[0]!.alarmOnly).toBe(false);
    expect(baked.lights[1]!.alarmOnly).toBe(true);
    expect(baked.lights[1]!.mode).toBe('flicker');
    expect(baked.lights[1]!.color[0]).toBeGreaterThan(baked.lights[1]!.color[1]);
    expect(baked.lights[0]!.z).toBeCloseTo(0.9);
    expect(baked.lights[1]!.z).toBeCloseTo(0.6);
  });
});

describe('bakeLighting wall visibility', () => {
  it('a wall face behind another wall gets 0 from that light', () => {
    const level = levelOf(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const baked = bakeLighting(level);
    const tile = 1 * level.width + 4; // the dividing wall
    const facingLight = baked.wallVis.get(tile * 4 + 1)!; // -x face looks into the lit room
    const facingAway = baked.wallVis.get(tile * 4 + 0); // +x face looks into the dark room
    expect(facingLight[0]).toBe(0xff);
    expect(facingAway === undefined || facingAway[0] === 0).toBe(true);
  });

  it('far room outer wall is not lit through the divider', () => {
    const level = levelOf(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const baked = bakeLighting(level);
    const tile = 1 * level.width + 8;
    const face = baked.wallVis.get(tile * 4 + 1); // -x face of the east border wall
    expect(face === undefined || face[0] === 0).toBe(true);
  });
});

describe('lightsByTile', () => {
  const grid = ['#'.repeat(32), '#' + '.'.repeat(30) + '#', '#'.repeat(32)];

  it('lightsByTile excludes lights beyond radius', () => {
    const level = levelOf(grid, [{ x: 1.5, y: 1.5 }]);
    const baked = bakeLighting(level);
    const near = baked.lightsByTile[1 * level.width + 4]!;
    const far = baked.lightsByTile[1 * level.width + 25]!;
    expect(Array.from(near)).toEqual([0]);
    expect(far.length).toBe(0);
    expect(LIGHT_RADIUS).toBe(9);
  });

  it('excludes lights with no visibility to the tile', () => {
    const level = levelOf(TWO_ROOMS, [{ x: 1.5, y: 1.5 }]);
    const baked = bakeLighting(level);
    expect(baked.lightsByTile[1 * level.width + 6]!.length).toBe(0);
    expect(Array.from(baked.lightsByTile[1 * level.width + 2]!)).toEqual([0]);
  });
});
