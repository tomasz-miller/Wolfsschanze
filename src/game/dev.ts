import { AMMO_MAX } from '../sim/tuning';
import type { Player } from '../sim/types';

/** Dev query flags: `?dev` (any value) enables dev codes, `?dev=sprites` also the sprite sheet. Pure: takes the search string. */
export function devFlags(search: string): { enabled: boolean; sprites: boolean } {
  const p = new URLSearchParams(search);
  return { enabled: p.has('dev'), sprites: p.get('dev') === 'sprites' };
}

/** What main.ts loads: the sprite sheet for `?dev=sprites`, the game for anything else (`?dev` plays with cheats). */
export function entryFor(search: string): 'sprites' | 'game' {
  return devFlags(search).sprites ? 'sprites' : 'game';
}

/**
 * F1 (dev only): every weapon in slot order and a full ammo pool; the weapon in hand stays. It mutates the player
 * outside `step`, which only a dev cheat may do.
 */
export function giveAll(p: Player): void {
  p.weapons = ['knife', 'pistol', 'lmg', 'hmg'];
  p.ammo = AMMO_MAX;
}

/** F2 (dev only): flips god mode and returns the new value. Mutates the player outside `step`, like giveAll. */
export function toggleGod(p: Player): boolean {
  p.god = !p.god;
  return p.god;
}

/** F3 readout: frame time smoothed over about ten frames; `prev` 0 starts at the first sample. */
export function smoothFrameMs(prev: number, ms: number): number {
  return prev === 0 ? ms : prev + (ms - prev) * 0.1;
}
