import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { Command, Loadout, WeaponId, World } from '../../src/sim/types';
import { IDLE, createWorld, step } from '../../src/sim/world';

const GRID = ['#####', '#...#', '#####'];

function mk(weapons: WeaponId[], current: WeaponId, ammo = 20): World {
  const loadout: Loadout = { health: 100, ammo, weapons, current };
  return createWorld(parseLevel({ id: 't', name: 'T', grid: GRID, objects: [], player: { x: 1, y: 1, facing: 'E' } }), 1, loadout);
}

const NEXT: Command = { ...IDLE, cycle: 1 };
const PREV: Command = { ...IDLE, cycle: -1 };
const ALL: WeaponId[] = ['knife', 'pistol', 'lmg', 'hmg'];

describe('weapon cycle (mouse wheel)', () => {
  it('cycle 1 selects the next owned weapon in slot order', () => {
    const w = mk(ALL, 'knife');
    const seen: WeaponId[] = [];
    for (let i = 0; i < 4; i++) {
      step(w, NEXT);
      seen.push(w.player.current);
    }
    expect(seen).toEqual(['pistol', 'lmg', 'hmg', 'knife']); // wraps after hmg
  });

  it('cycle -1 selects the previous owned weapon and wraps from the knife to the last one', () => {
    const w = mk(ALL, 'knife');
    const seen: WeaponId[] = [];
    for (let i = 0; i < 4; i++) {
      step(w, PREV);
      seen.push(w.player.current);
    }
    expect(seen).toEqual(['hmg', 'lmg', 'pistol', 'knife']);
  });

  it('skips weapons the player does not own, both ways', () => {
    const w = mk(['knife', 'pistol', 'hmg'], 'pistol');
    step(w, NEXT);
    expect(w.player.current).toBe('hmg');
    step(w, PREV);
    expect(w.player.current).toBe('pistol');
    step(w, PREV);
    expect(w.player.current).toBe('knife');
    step(w, PREV);
    expect(w.player.current).toBe('hmg');
  });

  it('follows slot order even when the owned list is not sorted', () => {
    const w = mk(['hmg', 'knife', 'pistol'], 'knife');
    step(w, NEXT);
    expect(w.player.current).toBe('pistol');
  });

  it('with only one weapon owned nothing changes', () => {
    const w = mk(['knife'], 'knife');
    step(w, NEXT);
    expect(w.player.current).toBe('knife');
    step(w, PREV);
    expect(w.player.current).toBe('knife');
  });

  it('select wins when both select and cycle are set', () => {
    const w = mk(ALL, 'knife');
    step(w, { ...IDLE, select: 'hmg', cycle: 1 });
    expect(w.player.current).toBe('hmg');
  });

  it('an owned firearm with no ammo is refused exactly as select refuses it', () => {
    const bySelect = mk(['knife', 'pistol'], 'knife', 0);
    step(bySelect, { ...IDLE, select: 'pistol' });
    const byCycle = mk(['knife', 'pistol'], 'knife', 0);
    step(byCycle, NEXT);
    expect(bySelect.player.current).toBe('knife');
    expect(byCycle.player.current).toBe(bySelect.player.current);
  });

  it('a cycle that switches drops a buffered press, like select', () => {
    const w = mk(ALL, 'pistol');
    step(w, { ...IDLE, fire: true }); // shot, cooldown running
    step(w, { ...IDLE, firePressed: true }); // buffered
    expect(w.player.firePending).toBe(true);
    step(w, NEXT);
    expect(w.player.current).toBe('lmg');
    expect(w.player.firePending).toBe(false);
  });
});
