import type { ParsedLevel } from './parse';
import type { Tile } from './types';

/** A lamp must sit at most this far (in tiles) from the face of the wall that carries it. */
export const LIGHT_MOUNT_MAX = 0.2;
/**
 * ...and at least this far: closer than the renderer's 0.02 face offset a lamp no longer lights its own wall, and
 * the fixture needs room for its plate and arm.
 */
export const LIGHT_MOUNT_MIN = 0.05;

/** Where a lamp hangs: the carrying face's outward normal (wall towards lamp) and the distance to that face. */
export interface LightMount {
  nx: number;
  ny: number;
  dist: number;
}

const FACES: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Tiles that can carry a lamp: fixed solid blocks. Never doors, and never pushwalls (the lamp would be left hanging). */
function carries(t: Tile | undefined): boolean {
  return t === 'wall' || t === 'elevator' || t === 'alarmSwitch';
}

/**
 * The wall face a lamp at (x, y) is mounted on: the lamp's tile must be empty and the nearest face of a fixed solid
 * neighbour (wall, elevator, alarmSwitch) LIGHT_MOUNT_MIN..LIGHT_MOUNT_MAX away. Null for a free-standing lamp, and
 * for one closer than LIGHT_MOUNT_MIN to any such face.
 * Ties go to the first face in the order +x, -x, +y, -y (of the normal).
 */
export function lightMount(level: ParsedLevel, x: number, y: number): LightMount | null {
  const { width, height, tiles } = level;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= width || ty >= height || tiles[ty * width + tx] !== 'empty') return null;
  let best: LightMount | null = null;
  for (const [nx, ny] of FACES) {
    // The wall tile lies against the normal.
    const wx = tx - nx;
    const wy = ty - ny;
    if (wx < 0 || wy < 0 || wx >= width || wy >= height || !carries(tiles[wy * width + wx])) continue;
    const dist = nx > 0 ? x - tx : nx < 0 ? tx + 1 - x : ny > 0 ? y - ty : ty + 1 - y;
    if (dist < LIGHT_MOUNT_MIN - 1e-9) return null;
    if (dist > LIGHT_MOUNT_MAX + 1e-9) continue;
    if (!best || dist < best.dist) best = { nx, ny, dist };
  }
  return best;
}
