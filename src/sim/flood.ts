import type { Vec2 } from '../core/math';
import type { World } from './types';

/** 4-neighbour offsets in a fixed order. */
const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/**
 * Breadth-first flood over 4-neighbour tiles from the tile of `from`. A tile is entered only if `open(x, y)` holds
 * and it is at most `maxSteps` steps from the start; the start tile is always reached. Returns the step count of every
 * tile in row-major order, -1 where the flood did not reach. Cost is linear in the tiles reached (at most
 * 2·maxSteps² + 2·maxSteps + 1) plus one typed-array allocation of the grid size.
 */
export function flood(world: World, from: Vec2, maxSteps: number, open: (x: number, y: number) => boolean): Int16Array {
  const { width, height } = world.grid;
  const dist = new Int16Array(width * height).fill(-1);
  const sx = Math.floor(from.x);
  const sy = Math.floor(from.y);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return dist;
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const start = sy * width + sx;
  dist[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++]!;
    const d = dist[cur]!;
    if (d >= maxSteps) continue;
    const cx = cur % width;
    const cy = (cur - cx) / width;
    for (const [ox, oy] of DIRS) {
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      if (dist[ni]! >= 0 || !open(nx, ny)) continue;
      dist[ni] = d + 1;
      queue[tail++] = ni;
    }
  }
  return dist;
}
