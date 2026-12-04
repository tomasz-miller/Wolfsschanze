import type { KeyValueStore } from '../platform/storage';
import { AMMO_MAX, HEALTH_MAX } from '../sim/tuning';
import type { Loadout, WeaponId } from '../sim/types';

/** localStorage key of the autosave. */
export const SAVE_KEY = 'wolfsschanze.save.v1';

/** Written at the start of every level (spec §6 "Postęp"): which level, and what the player carried into it. */
export interface SaveData {
  version: 1;
  levelIndex: number;
  loadout: Loadout;
}

const WEAPON_IDS: readonly WeaponId[] = ['knife', 'pistol', 'lmg', 'hmg'];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isWeapon = (v: unknown): v is WeaponId => typeof v === 'string' && (WEAPON_IDS as readonly string[]).includes(v);
const isIntIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

function parseLoadout(v: unknown): Loadout | null {
  if (!isRecord(v)) return null;
  const { health, ammo, weapons, current } = v;
  if (!isIntIn(health, 1, HEALTH_MAX) || !isIntIn(ammo, 0, AMMO_MAX)) return null;
  if (!Array.isArray(weapons) || !weapons.every(isWeapon) || new Set(weapons).size !== weapons.length) return null;
  if (!isWeapon(current) || !weapons.includes(current)) return null;
  return { health, ammo, weapons: weapons.slice(), current };
}

/**
 * Reads the autosave (R14f). Returns null when there is none, when the store throws, and when any field is invalid:
 * version 1, `levelIndex` an integer in [0, levelCount), health an integer in 1..HEALTH_MAX, ammo an integer in
 * 0..AMMO_MAX, weapons distinct known ids and `current` one of them.
 */
export function loadSave(store: KeyValueStore, levelCount = Number.POSITIVE_INFINITY): SaveData | null {
  let raw: string | null;
  try {
    raw = store.get(SAVE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(v) || v.version !== 1) return null;
  const { levelIndex } = v;
  if (typeof levelIndex !== 'number' || !Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex >= levelCount) {
    return null;
  }
  const loadout = parseLoadout(v.loadout);
  return loadout ? { version: 1, levelIndex, loadout } : null;
}

/** Writes the autosave; a failing store is ignored (the game goes on without one). */
export function writeSave(store: KeyValueStore, s: SaveData): void {
  try {
    store.set(SAVE_KEY, JSON.stringify(s));
  } catch {
    // Storage unavailable: nothing to do.
  }
}

/**
 * Removes the autosave after the episode is done. KeyValueStore has no delete, so it writes an empty value, which
 * loadSave reads as no save.
 */
export function clearSave(store: KeyValueStore): void {
  try {
    store.set(SAVE_KEY, '');
  } catch {
    // Storage unavailable: nothing to do.
  }
}
