import type { Vec2 } from '../core/math';
import { canSee } from './ai/perception';
import { activateBoss, becomeAlerted, isOnDuty, startInvestigating } from './ai/state';
import { doorAt, isPassable } from './doors';
import { flood } from './flood';
import { BURST_SHOTS, BURST_THRESHOLD, NOISE_MAX_DIST, STEP_NOISE_DIST } from './tuning';
import type { Enemy, WeaponId, World } from './types';

/**
 * Sound passes a tile that is passable (isPassable: not solid, not under a moving pushwall, a door open at least
 * DOOR_PASSABLE_OPEN) unless it is a door that is closed or closing.
 */
function carriesSound(world: World, x: number, y: number): boolean {
  if (!isPassable(world, x, y)) return false;
  if (world.grid.tile(x, y) === 'empty') return true;
  const d = doorAt(world, x, y);
  return d !== undefined && d.state !== 'closed' && d.state !== 'closing';
}

/**
 * Ids (in id order) of the living enemies that hear a noise at `at` (R13a): a 4-neighbour flood over tiles that
 * carry sound (see carriesSound), at most `maxDist` steps from the tile of `at`. Solid decor does not block sound.
 */
export function propagateNoise(world: World, at: Vec2, maxDist: number = NOISE_MAX_DIST): number[] {
  const dist = flood(world, at, maxDist, (x, y) => carriesSound(world, x, y));
  const { width, height } = world.grid;
  const ids: number[] = [];
  for (const e of world.enemies) {
    if (e.state === 'dead') continue;
    const x = Math.floor(e.pos.x);
    const y = Math.floor(e.pos.y);
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    if (dist[y * width + x]! >= 0) ids.push(e.id);
  }
  return ids;
}

/**
 * Enemies react to a player shot fired at `at` (R13a), before the AI tick so the reaction shows in the same tick.
 * An enemy on duty (isOnDuty: stand, patrol, return, investigate) or searching that hears it turns to the shot, takes
 * it as `lastSeen` and becomes alerted (normal reaction delay, `alert`, a dog's `bark`); its partner is alarmed the
 * same way afterwards, as with sight. Any other living enemy only takes the shot as `lastSeen`, and only while it
 * cannot see the player. A boss that hears it is activated instead (R16e); an active one only takes it as `lastSeen`
 * like the rest. Every shot is recorded in `playerShots` for the burst alarm, with its burst weight unless that is 1
 * (Task 15d).
 */
function hearShot(world: World, at: Vec2, weapon: WeaponId): void {
  const ids = propagateNoise(world, at);
  const heard = ids.length > 0;
  const weight = weapon === 'knife' ? 1 : BURST_SHOTS / BURST_THRESHOLD[weapon];
  world.playerShots.push(weight === 1 ? { tick: world.tick, heard } : { tick: world.tick, heard, weight });
  const partners: Enemy[] = [];
  for (const id of ids) {
    const e = world.enemies.find((x) => x.id === id);
    if (!e) continue;
    if (e.boss && !e.boss.active) {
      activateBoss(world, e);
    } else if (e.kind !== 'boss' && (isOnDuty(e) || e.state === 'search')) {
      becomeAlerted(world, e, at);
      const p = e.partner === undefined ? undefined : world.enemies.find((x) => x.id === e.partner);
      if (p) partners.push(p);
    } else if (!canSee(world, e)) {
      e.lastSeen = { x: at.x, y: at.y };
    }
  }
  for (const p of partners) {
    if (isOnDuty(p) || p.state === 'search') becomeAlerted(world, p, at);
  }
}

/**
 * Processes the player firearm shots among `world.events` from index `from` on (the events of this tick's weapon
 * step). The knife is silent and emits no `shot`; enemy shots (`by` an enemy id) make no noise.
 */
export function hearPlayerShots(world: World, from: number): void {
  const end = world.events.length;
  for (let i = from; i < end; i++) {
    const ev = world.events[i]!;
    if (ev.t === 'shot' && ev.by === 'player') hearShot(world, ev.pos, ev.weapon);
  }
}

/**
 * The player's footsteps this tick (AI stage A Task 3; step() calls it after the move, only when the player moved
 * without sneaking). Every enemy on duty (isOnDuty: stand, patrol, return, investigate) that hears them within
 * STEP_NOISE_DIST (propagateNoise: closed doors block, decor does not) investigates the player's position
 * (startInvestigating). A boss, even an inactive one, and a boss's dogs (`owner`) never hear steps. No `alert`, no
 * event, no rng value: the enemy only turns and walks there; sight does the rest.
 */
export function hearPlayerSteps(world: World): void {
  const at = world.player.pos;
  for (const id of propagateNoise(world, at, STEP_NOISE_DIST)) {
    const e = world.enemies.find((x) => x.id === id);
    if (!e || e.kind === 'boss' || e.owner !== undefined || !isOnDuty(e)) continue;
    startInvestigating(world, e, at);
  }
}
