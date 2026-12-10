import { describe, expect, it } from 'vitest';
import { devLevelsFromSearch } from '../../src/dev/level';
import { BOSS_ARENA_LEVEL } from '../../src/level/levels';

describe('devLevelsFromSearch', () => {
  it('?level=boss plays the boss arena alone', () => {
    expect(devLevelsFromSearch('?level=boss')).toEqual([BOSS_ARENA_LEVEL]);
    expect(devLevelsFromSearch('?give=all&level=boss')).toEqual([BOSS_ARENA_LEVEL]);
  });

  it('anything else leaves the normal levels', () => {
    expect(devLevelsFromSearch('')).toBeUndefined();
    expect(devLevelsFromSearch('?give=all')).toBeUndefined();
    expect(devLevelsFromSearch('?level=nope')).toBeUndefined();
  });
});
