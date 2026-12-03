/** All simulation numbers live here. Distances in tiles, speeds in tiles per second. */
export const PLAYER_SPEED = 3.0;
export const PLAYER_RADIUS = 0.25;
/** Door tiles with `open` at or above this value no longer block the player. */
export const DOOR_PASSABLE_OPEN = 0.9;
/** Largest distance (tiles) moved in a single collision sub-step. */
export const MAX_SUBSTEP = 0.2;

export const ENEMY_HEALTH = { guard: 25, soldier: 45, dog: 15, boss: 400 } as const;

/** Door opening/closing speed in fraction per second (fully open in 0.5 s). */
export const DOOR_SPEED = 1 / 0.5;
/** Seconds a door stays fully open before it tries to close. */
export const DOOR_HOLD = 4.0;
/** Pushwall speed in tiles per second. */
export const PUSHWALL_SPEED = 1;
/** Distance in tiles a pushwall slides. */
export const PUSHWALL_DISTANCE = 2;
/** Maximum distance (tiles) from the player centre at which `use` reaches a tile. */
export const USE_RANGE = 1.0;
/** Enemy collision circle radius in tiles. */
export const ENEMY_RADIUS = 0.3;

/** Shared ammo pool cap. */
export const AMMO_MAX = 99;
/**
 * Player weapons (brief Task 10). `cooldown` in seconds, `ammo` per shot, `dmg` inclusive [min, max],
 * `spreadDeg` full cone width in degrees (stored as radians in sim/weapons.ts WEAPONS), `range` in tiles.
 */
export const WEAPON_STATS = {
  knife: { cooldown: 0.4, auto: false, ammo: 0, dmg: [10, 18], spreadDeg: 0, range: 1.0, silent: true },
  pistol: { cooldown: 0.35, auto: false, ammo: 1, dmg: [12, 20], spreadDeg: 1.5, range: 40, silent: false },
  lmg: { cooldown: 1 / 8, auto: true, ammo: 1, dmg: [10, 16], spreadDeg: 3, range: 40, silent: false },
  hmg: { cooldown: 1 / 14, auto: true, ammo: 1, dmg: [10, 16], spreadDeg: 4.5, range: 40, silent: false },
} as const;
/** Damage multiplier is 1 - min(DAMAGE_FALLOFF_MAX, d / DAMAGE_FALLOFF_DIST). */
export const DAMAGE_FALLOFF_DIST = 20;
export const DAMAGE_FALLOFF_MAX = 0.5;
/** A shot breaks a lamp when the ray passes within this many tiles of the lamp centre. */
export const LAMP_HIT_RADIUS = 0.08;
