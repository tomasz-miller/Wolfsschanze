import { angleTo } from '../../core/math';
import type { Vec2 } from '../../core/math';
import { REACTION } from '../tuning';
import type { AiState, Enemy, World } from '../types';

/**
 * Enters a state; any jam or stall bookkeeping from the previous state is dropped, and so is the alarm run target
 * (outside runToAlarm) and the wander spot and pause (outside search).
 */
export function setState(e: Enemy, s: AiState): void {
  e.state = s;
  e.stateTime = 0;
  e.blocked = 0;
  e.blockedBy = undefined;
  e.giveWay = 0;
  e.stall = 0;
  if (s !== 'runToAlarm') e.runTo = undefined;
  if (s !== 'search') {
    e.wander = undefined;
    e.pause = 0;
  }
}

/** Enters chase with no path, so the next chase tick plans one at once. */
export function startChase(e: Enemy): void {
  setState(e, 'chase');
  e.path = [];
  e.repath = 0;
}

/**
 * First sight, a partner's alarm or a heard shot: face `at` (the player's position by default, the shot position for
 * a heard shot), remember it as `lastSeen`, draw the reaction delay and emit `alert` (and a dog's `bark`).
 */
export function becomeAlerted(world: World, e: Enemy, at: Vec2 = world.player.pos): void {
  setState(e, 'alerted');
  e.reaction = world.rng.range(REACTION[0], REACTION[1]);
  e.lastSeen = { x: at.x, y: at.y };
  e.angle = angleTo(e.pos, e.lastSeen);
  e.path = [];
  world.events.push({ t: 'alert', enemy: e.id });
  if (e.kind === 'dog') world.events.push({ t: 'bark', enemy: e.id });
}
