import { DT } from '../core/fixedStep';
import { isTileOccupied } from './doors';
import { PUSHWALL_DISTANCE, PUSHWALL_SPEED } from './tuning';
import type { Pushwall, World } from './types';

/** True if the tile can receive a pushwall: empty floor with nobody standing in it. */
export function isTileFreeForPushwall(world: World, x: number, y: number): boolean {
  return world.grid.tile(x, y) === 'empty' && !isTileOccupied(world, x, y);
}

/** Stops the block at a whole-tile `offset` and turns the tile it rests in into a solid pushwall tile. */
function finish(world: World, pw: Pushwall, offset: number): void {
  pw.offset = offset;
  pw.active = false;
  pw.done = true;
  world.grid.setTile(pw.x + pw.dir.x * offset, pw.y + pw.dir.y * offset, 'pushwall');
}

export function updatePushwalls(world: World): void {
  for (const pw of world.pushwalls) {
    if (!pw.active) continue;
    const next = pw.offset + PUSHWALL_SPEED * DT;
    const curTile = Math.ceil(pw.offset);
    const nextTile = Math.ceil(next);
    if (nextTile > curTile && nextTile <= PUSHWALL_DISTANCE) {
      // Block is about to start entering a new tile.
      if (!isTileFreeForPushwall(world, pw.x + pw.dir.x * nextTile, pw.y + pw.dir.y * nextTile)) {
        finish(world, pw, curTile);
        continue;
      }
    }
    if (next >= PUSHWALL_DISTANCE) finish(world, pw, PUSHWALL_DISTANCE);
    else pw.offset = next;
  }
}
