/** All simulation numbers live here. Distances in tiles, speeds in tiles per second. */
export const PLAYER_SPEED = 3.0;
export const PLAYER_RADIUS = 0.25;
/** Door tiles with `open` at or above this value no longer block the player. */
export const DOOR_PASSABLE_OPEN = 0.9;
/** Largest distance (tiles) moved in a single collision sub-step. */
export const MAX_SUBSTEP = 0.2;

export const ENEMY_HEALTH = { guard: 25, soldier: 45, dog: 15, boss: 400 } as const;
