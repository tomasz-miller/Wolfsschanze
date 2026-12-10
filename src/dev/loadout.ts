import { AMMO_MAX } from '../sim/tuning';
import type { Loadout } from '../sim/types';
import { DEFAULT_LOADOUT } from '../sim/world';

/** `?give=all`: every weapon and a full ammo pool, for playtesting before weapon pickups exist. */
export const GIVE_ALL_LOADOUT: Loadout = {
  health: DEFAULT_LOADOUT.health,
  ammo: AMMO_MAX,
  weapons: ['knife', 'pistol', 'lmg', 'hmg'],
  current: 'pistol',
};

/** Starting loadout for a page URL query string (`location.search`); DEFAULT_LOADOUT unless `give=all`. */
export function loadoutFromSearch(search: string): Loadout {
  return new URLSearchParams(search).get('give') === 'all' ? GIVE_ALL_LOADOUT : DEFAULT_LOADOUT;
}
