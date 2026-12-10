import { DT } from '../core/fixedStep';
import { DOOR_HOLD, DOOR_PASSABLE_OPEN, DOOR_SPEED, ENEMY_RADIUS, PLAYER_RADIUS } from './tuning';
import type { Door, World } from './types';

export function doorAt(world: World, x: number, y: number): Door | undefined {
  for (const d of world.doors) if (d.x === x && d.y === y) return d;
  return undefined;
}

/**
 * True if the player's square body (half-size PLAYER_RADIUS) strictly overlaps the tile, or a living enemy's
 * circle (ENEMY_RADIUS) overlaps it. Shared by doors (never close on someone) and pushwalls (never crush).
 */
export function isTileOccupied(world: World, tx: number, ty: number): boolean {
  const p = world.player.pos;
  if (Math.abs(p.x - (tx + 0.5)) < 0.5 + PLAYER_RADIUS && Math.abs(p.y - (ty + 0.5)) < 0.5 + PLAYER_RADIUS) {
    return true;
  }
  for (const e of world.enemies) {
    if (e.state === 'dead') continue;
    const nx = Math.min(Math.max(e.pos.x, tx), tx + 1);
    const ny = Math.min(Math.max(e.pos.y, ty), ty + 1);
    const dx = e.pos.x - nx;
    const dy = e.pos.y - ny;
    if (dx * dx + dy * dy < ENEMY_RADIUS * ENEMY_RADIUS) return true;
  }
  return false;
}

/** Tile-level passability: empty floor not covered by a moving pushwall, or a sufficiently open door. */
export function isPassable(world: World, x: number, y: number): boolean {
  const tile = world.grid.tile(x, y);
  if (tile === 'empty') {
    for (const pw of world.pushwalls) {
      if (!pw.active) continue;
      const lo = Math.floor(pw.offset);
      const hi = Math.ceil(pw.offset);
      if ((pw.x + pw.dir.x * lo === x && pw.y + pw.dir.y * lo === y) || (pw.x + pw.dir.x * hi === x && pw.y + pw.dir.y * hi === y)) {
        return false;
      }
    }
    return true;
  }
  if (tile === 'door' || tile === 'brassDoor' || tile === 'ironDoor') {
    const d = doorAt(world, x, y);
    return d !== undefined && d.open >= DOOR_PASSABLE_OPEN;
  }
  return false;
}

/**
 * Opens a door for whoever uses it (the player's `use`, an enemy on its path): a closed door starts opening and emits
 * `door`, a closing door reopens, an open door restarts its hold time. Lock checks are the caller's job.
 */
export function openDoor(world: World, d: Door): void {
  if (d.state === 'closed') {
    d.state = 'opening';
    world.events.push({ t: 'door', x: d.x, y: d.y, open: true });
  } else if (d.state === 'closing') {
    d.state = 'opening';
  } else if (d.state === 'open') {
    d.timer = DOOR_HOLD;
  }
}

export function updateDoors(world: World): void {
  for (const d of world.doors) {
    switch (d.state) {
      case 'closed':
        break;
      case 'opening':
        d.open += DOOR_SPEED * DT;
        if (d.open >= 1) {
          d.open = 1;
          d.state = 'open';
          d.timer = DOOR_HOLD;
        }
        break;
      case 'open':
        d.timer -= DT;
        if (d.timer <= 0 && !isTileOccupied(world, d.x, d.y)) {
          d.state = 'closing';
          world.events.push({ t: 'door', x: d.x, y: d.y, open: false });
        }
        break;
      case 'closing':
        if (isTileOccupied(world, d.x, d.y)) {
          d.state = 'opening';
          break;
        }
        d.open -= DOOR_SPEED * DT;
        if (d.open <= 0) {
          d.open = 0;
          d.state = 'closed';
        }
        break;
    }
  }
}
