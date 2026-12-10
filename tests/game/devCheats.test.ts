import { describe, expect, it } from 'vitest';
import { entryFor, giveAll, smoothFrameMs, toggleGod } from '../../src/game/dev';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { AMMO_MAX } from '../../src/sim/tuning';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const player = () => createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT).player;

describe('dev cheats', () => {
  it('giveAll owns all four weapons in slot order and fills the ammo to AMMO_MAX', () => {
    const p = player();
    p.ammo = 3;
    p.current = 'knife';
    giveAll(p);
    expect(p.weapons).toEqual(['knife', 'pistol', 'lmg', 'hmg']);
    expect(p.ammo).toBe(AMMO_MAX);
    expect(AMMO_MAX).toBe(99);
    expect(p.current).toBe('knife');
    expect(DEFAULT_LOADOUT.weapons).toEqual(['knife', 'pistol']);
  });

  it('toggleGod flips god mode and returns the new value', () => {
    const p = player();
    expect(p.god).toBe(false);
    expect(toggleGod(p)).toBe(true);
    expect(p.god).toBe(true);
    expect(toggleGod(p)).toBe(false);
    expect(p.god).toBe(false);
  });

  it('entryFor: ?dev=sprites opens the sprite sheet, anything else the game', () => {
    expect(entryFor('?dev=sprites')).toBe('sprites');
    expect(entryFor('?give=all&dev=sprites')).toBe('sprites');
    expect(entryFor('?dev')).toBe('game');
    expect(entryFor('?dev=1')).toBe('game');
    expect(entryFor('')).toBe('game');
    expect(entryFor('?level=boss')).toBe('game');
  });

  it('smoothFrameMs starts at the first sample and then moves a tenth of the way', () => {
    expect(smoothFrameMs(0, 20)).toBe(20);
    expect(smoothFrameMs(20, 10)).toBeCloseTo(19, 10);
    expect(smoothFrameMs(16, 16)).toBe(16);
  });
});
