import type { Vec2 } from '../core/math';
import { ENEMY_RADIUS, PLAYER_RADIUS } from './tuning';
import type { Enemy, World } from './types';

/** What stopped a move: the player or the id of an enemy. */
export type Blocker = 'player' | number;

export interface AxisClamp {
  value: number;
  /** Set when another actor shortened the move. */
  blocker?: Blocker;
}

/**
 * Limits a move of `pos` along `axis` to the coordinate `to` so that the mover's circle (radius `r`) does not run into
 * another living actor: the player (PLAYER_RADIUS) unless the mover is the player (`self === null`), and every living
 * enemy (ENEMY_RADIUS) other than `self`. Dead enemies never block.
 *
 * A move that starts outside a circle stops at first contact. A move that starts inside an overlap (spawned or
 * pushed there) is allowed when it leads away from the other centre along the axis and refused when it leads deeper,
 * so overlapping actors separate by walking apart and nobody is ever teleported out.
 */
export function clampAgainstActors(
  world: World,
  self: Enemy | null,
  pos: Vec2,
  r: number,
  axis: 'x' | 'y',
  to: number,
): AxisClamp {
  const from = pos[axis];
  const out: AxisClamp = { value: to };
  if (to === from) return out;
  const other = axis === 'x' ? pos.y : pos.x;
  const forward = to > from;

  const test = (c: Vec2, cr: number, who: Blocker): void => {
    const sum = r + cr;
    const o = other - (axis === 'x' ? c.y : c.x);
    if (Math.abs(o) >= sum) return;
    const ca = c[axis];
    const half = Math.sqrt(sum * sum - o * o);
    let limit: number;
    if (from > ca - half && from < ca + half) {
      // Already overlapping: refuse only a move towards the other centre.
      if ((to - from) * (ca - from) <= 0) return;
      limit = from;
    } else if (forward) {
      if (from > ca) return;
      limit = ca - half;
    } else {
      if (from < ca) return;
      limit = ca + half;
    }
    if (forward ? limit < out.value : limit > out.value) {
      out.value = limit;
      out.blocker = who;
    }
  };

  if (self !== null) test(world.player.pos, PLAYER_RADIUS, 'player');
  for (const e of world.enemies) {
    if (e === self || e.state === 'dead') continue;
    test(e.pos, ENEMY_RADIUS, e.id);
  }
  return out;
}
