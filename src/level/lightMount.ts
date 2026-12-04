import type { ParsedLevel } from './parse';
import type { Tile } from './types';

/** A lamp must sit at most this far (in tiles) from the face of the wall that carries it. */
export const LIGHT_MOUNT_MAX = 0.2;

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

/** Tiles that can carry a lamp: full solid blocks, never doors. */
function carries(t: Tile | undefined): boolean {
  return t === 'wall' || t === 'elevator' || t === 'alarmSwitch' || t === 'pushwall';
}

/**
 * The wall face a lamp at (x, y) is mounted on: the lamp's tile must be empty and the nearest face of a solid
 * neighbour (wall, elevator, alarmSwitch, pushwall) at most LIGHT_MOUNT_MAX away. Null for a free-standing lamp.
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
    if (dist > LIGHT_MOUNT_MAX + 1e-9) continue;
    if (!best || dist < best.dist) best = { nx, ny, dist };
  }
  return best;
}
