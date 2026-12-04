import {
  AMMO_MAX,
  AMMO_PICKUP,
  HEALTH_MAX,
  MEDKIT_HEAL,
  PICKUP_RADIUS,
  RATION_HEAL,
  WEAPON_PICKUP_AMMO,
} from './tuning';
import type { Pickup, Player, WeaponId, World } from './types';
import { selectWeapon } from './weapons';

/** Slot order of the player's weapons; a picked-up weapon is inserted at its slot. */
const SLOT_ORDER: readonly WeaponId[] = ['knife', 'pistol', 'lmg', 'hmg'];

function heal(p: Player, amount: number): boolean {
  if (p.health >= HEALTH_MAX) return false;
  p.health = Math.min(HEALTH_MAX, p.health + amount);
  return true;
}

function addAmmo(p: Player, amount: number): boolean {
  if (p.ammo >= AMMO_MAX) return false;
  p.ammo = Math.min(AMMO_MAX, p.ammo + amount);
  return true;
}

/** A new weapon is always taken and selected; an owned one only gives its ammo, and is left lying at AMMO_MAX. */
function takeWeapon(p: Player, id: WeaponId): boolean {
  if (p.weapons.includes(id)) return addAmmo(p, WEAPON_PICKUP_AMMO);
  p.weapons.push(id);
  p.weapons.sort((a, b) => SLOT_ORDER.indexOf(a) - SLOT_ORDER.indexOf(b));
  p.ammo = Math.min(AMMO_MAX, p.ammo + WEAPON_PICKUP_AMMO);
  selectWeapon(p, id);
  return true;
}

/** Applies a pickup to the player; false if it is of no use now and stays where it lies. */
function apply(p: Player, item: Pickup): boolean {
  switch (item.kind) {
    case 'medkit':
      return heal(p, MEDKIT_HEAL);
    case 'ration':
      return heal(p, RATION_HEAL);
    case 'ammo':
      return addAmmo(p, item.amount ?? AMMO_PICKUP);
    case 'lmg':
    case 'hmg':
      return takeWeapon(p, item.kind);
    case 'brassKey':
      p.keys.brass = true;
      return true;
    case 'ironKey':
      p.keys.iron = true;
      return true;
  }
}

/**
 * Pickup step (R14b, R14c): the player takes every pickup whose centre lies within PICKUP_RADIUS of the player
 * centre and that is of use now. Each taken pickup is marked `taken` and emits one `pickup` event. Only while
 * playing.
 */
export function updatePickups(world: World): void {
  if (world.status !== 'playing') return;
  const p = world.player;
  const r2 = PICKUP_RADIUS * PICKUP_RADIUS;
  for (const item of world.pickups) {
    if (item.taken) continue;
    const dx = item.pos.x - p.pos.x;
    const dy = item.pos.y - p.pos.y;
    if (dx * dx + dy * dy > r2) continue;
    if (!apply(p, item)) continue;
    item.taken = true;
    world.events.push({ t: 'pickup', kind: item.kind });
  }
}
