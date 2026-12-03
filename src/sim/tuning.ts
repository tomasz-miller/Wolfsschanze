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
  knife: { cooldown: 0.3, auto: false, ammo: 0, dmg: [10, 18], spreadDeg: 0, range: 1.0, silent: true },
  pistol: { cooldown: 0.25, auto: false, ammo: 1, dmg: [12, 20], spreadDeg: 1.5, range: 40, silent: false },
  lmg: { cooldown: 1 / 8, auto: true, ammo: 1, dmg: [10, 16], spreadDeg: 3, range: 40, silent: false },
  hmg: { cooldown: 1 / 14, auto: true, ammo: 1, dmg: [10, 16], spreadDeg: 4.5, range: 40, silent: false },
} as const;
/** Damage multiplier is 1 - min(DAMAGE_FALLOFF_MAX, d / DAMAGE_FALLOFF_DIST). */
export const DAMAGE_FALLOFF_DIST = 20;
export const DAMAGE_FALLOFF_MAX = 0.5;
/** A shot breaks a lamp when the ray passes within this many tiles of the lamp centre. */
export const LAMP_HIT_RADIUS = 0.08;

/** Enemy walking speed in tiles per second (R11b). */
export const ENEMY_SPEED = { guard: 1.6, soldier: 1.6, boss: 1.4, dog: 4.5 } as const;
/** Half-width of the enemy view cone: 60 degrees, stored in radians. */
export const VIEW_HALF_ANGLE = (60 * Math.PI) / 180;
/** Enemies see the player up to this many tiles away. */
export const VIEW_RANGE = 20;
/** Seconds between first sight and the chase, drawn uniformly from [min, max) with the world rng. */
export const REACTION = [0.4, 0.8] as const;
/** Minimum seconds between two path searches of one enemy. */
export const REPATH_INTERVAL = 0.5;
/** Enemies at most this far apart at level start become alert partners. */
export const PARTNER_DIST = 2;
/** A* gives up after expanding this many nodes. */
export const MAX_PATH_NODES = 2000;
/** Seconds an enemy looks around at the player's last known position before standing down. */
export const SEARCH_TIME = 4;
/** Turning speed while searching in radians per second: one full turn per SEARCH_TIME. */
export const SEARCH_TURN_SPEED = (2 * Math.PI) / SEARCH_TIME;
/** A chasing enemy stops advancing this close to a player it has line of sight to. */
export const CHASE_HOLD_DIST = 1.5;
/**
 * Seconds an enemy may be held up by another enemy before it looks for a way around, and seconds it may make no
 * progress along its path (a wall, a pushwall come to rest) before it plans a new one.
 */
export const BLOCKED_REPATH_TIME = 1.0;
/** Seconds an enemy backs away to clear a jam with an enemy of lower id (see sim/ai/fsm.ts). */
export const GIVE_WAY_TIME = 0.5;
