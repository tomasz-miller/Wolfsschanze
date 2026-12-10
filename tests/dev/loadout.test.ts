import { describe, expect, it } from 'vitest';
import { loadoutFromSearch } from '../../src/dev/loadout';
import { AMMO_MAX } from '../../src/sim/tuning';
import { DEFAULT_LOADOUT } from '../../src/sim/world';

describe('loadoutFromSearch', () => {
  it('?give=all grants all weapons and full ammo', () => {
    const l = loadoutFromSearch('?give=all');
    expect(l.weapons).toEqual(['knife', 'pistol', 'lmg', 'hmg']);
    expect(l.ammo).toBe(AMMO_MAX);
    expect(l.current).toBe('pistol');
    expect(l.health).toBe(DEFAULT_LOADOUT.health);
    expect(loadoutFromSearch('?dev=x&give=all').weapons).toHaveLength(4);
  });

  it('default search keeps DEFAULT_LOADOUT', () => {
    expect(loadoutFromSearch('')).toBe(DEFAULT_LOADOUT);
    expect(loadoutFromSearch('?give=none')).toBe(DEFAULT_LOADOUT);
    expect(loadoutFromSearch('?dev=sprites')).toBe(DEFAULT_LOADOUT);
  });
});
