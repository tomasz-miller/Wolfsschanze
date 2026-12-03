import { describe, expect, it } from 'vitest';
import { Grid } from '../../src/level/grid';
import { parseLevel } from '../../src/level/parse';

function make() {
  return parseLevel({
    id: 't',
    name: 'Test',
    grid: ['#####', '#.D.#', '#####'],
    objects: [],
    player: { x: 1.5, y: 1.5, facing: 'E' },
  });
}

describe('Grid', () => {
  it('reads tiles and dimensions', () => {
    const g = new Grid(make());
    expect(g.width).toBe(5);
    expect(g.height).toBe(3);
    expect(g.tile(1, 1)).toBe('empty');
    expect(g.tile(2, 1)).toBe('door');
    expect(g.tile(0, 0)).toBe('wall');
  });

  it('out of bounds is wall', () => {
    const g = new Grid(make());
    expect(g.tile(-1, 0)).toBe('wall');
    expect(g.tile(0, -1)).toBe('wall');
    expect(g.tile(5, 1)).toBe('wall');
    expect(g.tile(1, 3)).toBe('wall');
  });

  it('setTile changes the tile', () => {
    const g = new Grid(make());
    g.setTile(2, 1, 'empty');
    expect(g.tile(2, 1)).toBe('empty');
  });

  it('setTile ignores out of bounds', () => {
    const g = new Grid(make());
    expect(() => g.setTile(99, 99, 'empty')).not.toThrow();
  });

  it('setTile does not mutate parsed level', () => {
    const lvl = make();
    const g = new Grid(lvl);
    g.setTile(2, 1, 'empty');
    expect(lvl.tiles[1 * 5 + 2]).toBe('door');
    expect(new Grid(lvl).tile(2, 1)).toBe('door');
  });

  it('getTiles reflects current tiles in row-major order', () => {
    const g = new Grid(make());
    expect(g.getTiles()).toHaveLength(15);
    expect(g.getTiles()[7]).toBe('door');
    g.setTile(2, 1, 'empty');
    expect(g.getTiles()[7]).toBe('empty');
  });
});
