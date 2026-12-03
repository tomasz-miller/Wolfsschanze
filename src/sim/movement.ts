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

/**
 * Moves the player centre along one axis by `d`; if the square body (half-size PLAYER_RADIUS) would overlap
 * a blocking tile, the coordinate is clamped exactly to that tile's face.
 */
function moveAxis(world: World, axis: 'x' | 'y', d: number): void {
  const p = world.player.pos;
  const r = PLAYER_RADIUS;
  const next = p[axis] + d;
  const other = axis === 'x' ? p.y : p.x;
  // Tiles overlapped by the box on the other axis (strict overlap: flush contact does not collide).
  const o0 = Math.floor(other - r);
  const o1 = Math.ceil(other + r) - 1;
  const a0 = Math.floor(next - r);
  const a1 = Math.ceil(next + r) - 1;
  const old = p[axis];
  let result = next;
  // Tiles already overlapped before the move: behind the centre they are being left (free to move away);
  // ahead of the centre, moving further in is refused. Only tiles newly entered clamp to their face.
  if (d > 0) {
    const entered = Math.ceil(old + r);
    for (let t = a0; t <= a1; t++) {
      if (t + 0.5 <= old || !rowBlocked(world, axis, t, o0, o1)) continue;
      result = t >= entered ? t - r : old;
      break;
    }
  } else {
    const entered = Math.floor(old - r) - 1;
    for (let t = a1; t >= a0; t--) {
      if (t + 0.5 >= old || !rowBlocked(world, axis, t, o0, o1)) continue;
      result = t <= entered ? t + 1 + r : old;
      break;
    }
  }
  p[axis] = result;
}

/** Any blocking tile at coordinate `t` on `axis`, across the other-axis range o0..o1. */
function rowBlocked(world: World, axis: 'x' | 'y', t: number, o0: number, o1: number): boolean {
  for (let o = o0; o <= o1; o++) {
    if (axis === 'x' ? isBlockedTile(world, t, o) : isBlockedTile(world, o, t)) return true;
  }
  return false;
}

/** Moves the player by (dx, dy) in sub-steps of at most MAX_SUBSTEP, axis-separated (x then y) for wall sliding. */
export function movePlayerBy(world: World, dx: number, dy: number): void {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / MAX_SUBSTEP));
  const sx = dx / n;
  const sy = dy / n;
  for (let i = 0; i < n; i++) {
    if (sx !== 0) moveAxis(world, 'x', sx);
    if (sy !== 0) moveAxis(world, 'y', sy);
  }
}

/** Applies turn and movement for one tick. */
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
  movePlayerBy(world, vx * PLAYER_SPEED * DT, vy * PLAYER_SPEED * DT);
}
