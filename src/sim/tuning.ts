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
