import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import { validateLevel } from '../../src/level/validate';
import { CAMPAIGN, TEST_LEVEL } from '../../src/level/levels';

describe('test level', () => {
  it('parses and validates with no issues', () => {
    const level = parseLevel(TEST_LEVEL);
    expect(validateLevel(level)).toEqual([]);
  });
  it('is not part of the campaign', () => {
    expect(CAMPAIGN).not.toContain(TEST_LEVEL);
  });
});

describe('test level doors', () => {
  it('every door is framed by solid tiles on opposite sides', () => {
    const level = parseLevel(TEST_LEVEL);
    const solid = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
      const t = level.tiles[y * level.width + x];
      return t !== undefined && t !== 'empty' && t !== 'door' && t !== 'brassDoor' && t !== 'ironDoor';
    };
    let doors = 0;
    level.tiles.forEach((t, i) => {
      if (t !== 'door' && t !== 'brassDoor' && t !== 'ironDoor') return;
      doors++;
      const x = i % level.width;
      const y = (i - x) / level.width;
      expect((solid(x, y - 1) && solid(x, y + 1)) || (solid(x - 1, y) && solid(x + 1, y))).toBe(true);
    });
    expect(doors).toBeGreaterThan(0);
  });
});
