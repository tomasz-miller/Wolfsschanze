import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import { validateLevel } from '../../src/level/validate';
import { BOSS_ARENA_LEVEL, CAMPAIGN } from '../../src/level/levels';

describe('boss arena dev level (R16h)', () => {
  const level = parseLevel(BOSS_ARENA_LEVEL);

  it('parses and validates with no issues', () => {
    expect(validateLevel(level)).toEqual([]);
  });

  it('is not part of the campaign', () => {
    expect(CAMPAIGN).not.toContain(BOSS_ARENA_LEVEL);
  });

  it('has Ratzenhuber in an arena of about 8x7 tiles with the elevator in its wall', () => {
    const bosses = BOSS_ARENA_LEVEL.objects.filter((o) => o.type === 'boss');
    expect(bosses).toHaveLength(1);
    const b = bosses[0]!;
    if (b.type !== 'boss') throw new Error('unreachable');
    expect(b.id).toBe('ratzenhuber');
    const { x0, y0, x1, y1 } = b.arena;
    expect(x1 - x0 + 1).toBe(8);
    expect(y1 - y0 + 1).toBe(7);
    const tile = (x: number, y: number) => level.tiles[y * level.width + x];
    let elevatorOnWall = false;
    for (let y = y0 - 1; y <= y1 + 1; y++) {
      for (let x = x0 - 1; x <= x1 + 1; x++) {
        const onBorder = x === x0 - 1 || x === x1 + 1 || y === y0 - 1 || y === y1 + 1;
        if (onBorder && tile(x, y) === 'elevator') elevatorOnWall = true;
      }
    }
    expect(elevatorOnWall).toBe(true);
    const kinds = BOSS_ARENA_LEVEL.objects.flatMap((o) => (o.type === 'pickup' ? [o.kind] : []));
    expect(kinds).toEqual(expect.arrayContaining(['medkit', 'ammo']));
    const lights = BOSS_ARENA_LEVEL.objects.filter((o) => o.type === 'light');
    expect(lights.some((o) => o.type === 'light' && o.color === 'warm')).toBe(true);
    expect(lights.some((o) => o.type === 'light' && o.color === 'red' && o.alarmOnly)).toBe(true);
  });

  it('has an alarm switch in the start room and a red alarm lamp near every area (Task 16 fix 1)', () => {
    const switches: [number, number][] = [];
    level.tiles.forEach((t, i) => {
      if (t === 'alarmSwitch') switches.push([i % level.width, Math.floor(i / level.width)]);
    });
    expect(switches).toHaveLength(1);
    const [sx, sy] = switches[0]!;
    // In the start room's wall (x 0..4, y 2..6).
    expect(sx).toBeLessThanOrEqual(4);
    expect(sy).toBeGreaterThanOrEqual(2);
    expect(sy).toBeLessThanOrEqual(6);
    const reds = BOSS_ARENA_LEVEL.objects.flatMap((o) => (o.type === 'light' && o.color === 'red' && o.alarmOnly ? [o] : []));
    const startRoom = reds.filter((o) => o.x >= 1 && o.x < 4 && o.y >= 3 && o.y < 6);
    const arena = reds.filter((o) => o.x >= 5 && o.x < 13 && o.y >= 1 && o.y < 8);
    expect(startRoom.length).toBeGreaterThanOrEqual(1);
    expect(arena.length).toBeGreaterThanOrEqual(4);
  });
});
