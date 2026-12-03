import { normAngle } from '../core/math';
import { DT } from '../core/fixedStep';
import { DOOR_PASSABLE_OPEN, MAX_SUBSTEP, PLAYER_RADIUS, PLAYER_SPEED } from './tuning';
import type { Command, World } from './types';

/** True if the tile stops the player: any non-empty tile (except a sufficiently open door) or a solid decor object. */
export function isBlockedTile(world: World, tx: number, ty: number): boolean {
  const tile = world.grid.tile(tx, ty);
  if (tile !== 'empty') {
    if (tile === 'door' || tile === 'brassDoor' || tile === 'ironDoor') {
      for (const d of world.doors) {
        if (d.x === tx && d.y === ty) return d.open < DOOR_PASSABLE_OPEN;
      }
    }
    return true;
  }
  for (const o of world.level.source.objects) {
    if (o.type === 'decor' && o.solid && Math.floor(o.x) === tx && Math.floor(o.y) === ty) return true;
  }
  return false;
}

/** Circle (radius PLAYER_RADIUS) at (px, py) overlaps any blocking tile. */
function collides(world: World, px: number, py: number): boolean {
  const r = PLAYER_RADIUS;
  const x0 = Math.floor(px - r);
  const x1 = Math.floor(px + r);
  const y0 = Math.floor(py - r);
  const y1 = Math.floor(py + r);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!isBlockedTile(world, tx, ty)) continue;
      const cx = Math.min(Math.max(px, tx), tx + 1);
      const cy = Math.min(Math.max(py, ty), ty + 1);
      const dx = px - cx;
      const dy = py - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

/** Applies turn and movement for one tick. Axis-separated (x then y) so the player slides along walls. */
export function movePlayer(world: World, cmd: Command): void {
  const p = world.player;
  p.angle = normAngle(p.angle + cmd.turn);

  if (cmd.forward === 0 && cmd.strafe === 0) return;

  const cos = Math.cos(p.angle);
  const sin = Math.sin(p.angle);
  let vx = cmd.forward * cos - cmd.strafe * sin;
  let vy = cmd.forward * sin + cmd.strafe * cos;
  if (cmd.forward !== 0 && cmd.strafe !== 0) {
    vx *= Math.SQRT1_2;
    vy *= Math.SQRT1_2;
  }
  const dx = vx * PLAYER_SPEED * DT;
  const dy = vy * PLAYER_SPEED * DT;

  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / MAX_SUBSTEP));
  const sx = dx / n;
  const sy = dy / n;
  for (let i = 0; i < n; i++) {
    if (sx !== 0 && !collides(world, p.pos.x + sx, p.pos.y)) p.pos.x += sx;
    if (sy !== 0 && !collides(world, p.pos.x, p.pos.y + sy)) p.pos.y += sy;
  }
}
