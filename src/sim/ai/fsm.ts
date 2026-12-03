import { DT } from '../../core/fixedStep';
import { angleTo, normAngle } from '../../core/math';
import type { Vec2 } from '../../core/math';
import { doorAt, isPassable, openDoor } from '../doors';
import { moveEnemyBy } from '../movement';
import {
  BLOCKED_REPATH_TIME,
  CHASE_HOLD_DIST,
  DOG_MELEE_RANGE,
  ENEMY_SPEED,
  GIVE_WAY_TIME,
  MAX_PATH_NODES,
  PARTNER_DIST,
  REACTION,
  REPATH_INTERVAL,
  SEARCH_TIME,
  SEARCH_TURN_SPEED,
} from '../tuning';
import type { Enemy, World } from '../types';
import { dogBite, tryStartAttack, updateAttack, updatePain } from './combat';
import { findPath } from './pathfind';
import { canSee, lineOfSight } from './perception';
import { setState, startChase } from './state';

/** Distance at which a path node counts as reached (the enemy is then snapped onto it). */
const ARRIVE_EPS = 1e-6;
/** A tick's movement shorter than this counts as no progress. */
const STALL_EPS = 1e-6;
/** An enemy opens a door on its path once the door tile centre is this close (it stands in a neighbouring tile). */
const DOOR_REACH = 1.5;

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const centreOf = (p: Vec2): Vec2 => ({ x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 });
const sameTile = (a: Vec2, b: Vec2): boolean => Math.floor(a.x) === Math.floor(b.x) && Math.floor(a.y) === Math.floor(b.y);
const byId = (world: World, id: number | undefined): Enemy | undefined =>
  id === undefined ? undefined : world.enemies.find((x) => x.id === id);

/**
 * Pairs alert partners at level start (R11e): in id order, each enemy without a partner takes the nearest other
 * enemy without a partner within PARTNER_DIST (lowest id on a tie). The boss is never partnered.
 */
export function assignPartners(enemies: Enemy[]): void {
  for (const a of enemies) {
    if (a.kind === 'boss' || a.partner !== undefined) continue;
    let best: Enemy | undefined;
    let bestD = Infinity;
    for (const b of enemies) {
      if (b === a || b.kind === 'boss' || b.partner !== undefined) continue;
      const d = dist(a.pos, b.pos);
      if (d <= PARTNER_DIST && d < bestD) {
        best = b;
        bestD = d;
      }
    }
    if (best) {
      a.partner = best.id;
      best.partner = a.id;
    }
  }
}

/** First sight (or a partner's alarm): face the player, draw the reaction delay, emit `alert` (and a dog's `bark`). */
function becomeAlerted(world: World, e: Enemy): void {
  setState(e, 'alerted');
  e.reaction = world.rng.range(REACTION[0], REACTION[1]);
  const p = world.player.pos;
  e.lastSeen = { x: p.x, y: p.y };
  e.angle = angleTo(e.pos, e.lastSeen);
  e.path = [];
  world.events.push({ t: 'alert', enemy: e.id });
  if (e.kind === 'dog') world.events.push({ t: 'bark', enemy: e.id });
}

/**
 * Called when `e` has been held up by another enemy for longer than BLOCKED_REPATH_TIME. Looks for a path to `goal`
 * that treats the blocker's tile as a wall. Without one, in a mutual jam (both hold each other up) between two patrols
 * one of them turns round (see canTurnRound); otherwise the enemy with the higher id gives way and the other waits for
 * it. A blocker counts as jammed only while it is itself pushing (see isPushing), never on a leftover `blockedBy`.
 * Returns true when `e` is stuck: no way around and no jam to wait out. Waits (returns false) while the repath timer
 * has not run out.
 */
function unblock(world: World, e: Enemy, goal: Vec2): boolean {
  if (e.repath > 0) return false;
  const b = byId(world, e.blockedBy);
  e.blocked = 0;
  if (!b) return false;
  if (!sameTile(e.pos, b.pos)) {
    e.repath = REPATH_INTERVAL;
    const avoid = { x: Math.floor(b.pos.x), y: Math.floor(b.pos.y) };
    const path = findPath(world, e.pos, goal, MAX_PATH_NODES, avoid);
    if (path && path.length > 0) {
      e.path = path;
      return false;
    }
  }
  if (b.blockedBy === e.id && isPushing(b)) {
    if (e.state === 'patrol' && b.state === 'patrol') {
      // Head-on patrols with no way round (R11l): one of them turns round instead of backing off, the higher id
      // if it can, otherwise the lower id. The other waits, marked as held up, until the way is clear. If neither
      // can turn (a single-waypoint patrol against one parked at its route end, say), the give-way below still runs
      // between the two patrols.
      const [hi, lo] = e.id > b.id ? [e, b] : [b, e];
      const turner = canTurnRound(hi) ? hi : canTurnRound(lo) ? lo : undefined;
      if (turner === e) {
        turnRound(e);
        return false;
      }
      if (turner === b) {
        e.blocked = DT;
        return false;
      }
    }
    // Mutual jam: the higher id backs off; the lower id waits for it and stays marked as held up, so the other
    // side still sees an active jam on its own turn.
    if (e.id > b.id) e.giveWay = GIVE_WAY_TIME;
    else e.blocked = DT;
    return false;
  }
  return true;
}

/** Index of the waypoint after `i` in the direction the patrol loop is walked. */
function nextWaypoint(e: Enemy, i: number): number {
  const n = e.patrol.length;
  return (((i + e.patrolDir) % n) + n) % n;
}

/** Index of the waypoint `e` came from: the one it heads for once it turns round. */
function waypointBehind(e: Enemy): number {
  const n = e.patrol.length;
  return (((e.patrolIdx - e.patrolDir) % n) + n) % n;
}

/**
 * A patrol can turn round if it has more than one waypoint and is not standing on the waypoint behind it (parked at
 * the end of its route there is nowhere to turn back to). One that has just left that waypoint can still turn.
 */
function canTurnRound(e: Enemy): boolean {
  return e.patrol.length > 1 && dist(e.pos, e.patrol[waypointBehind(e)]!) > ARRIVE_EPS;
}

/** Reverses the patrol direction, heads for the waypoint behind and plans again on the next tick. */
function turnRound(e: Enemy): void {
  e.patrolIdx = waypointBehind(e);
  e.patrolDir = e.patrolDir === 1 ? -1 : 1;
  dropPath(e);
}

/** True if the enemy is actively trying to move (chasing or patrolling) and is held up or giving way right now. */
function isPushing(b: Enemy): boolean {
  return (b.state === 'chase' || b.state === 'patrol') && (b.blocked > 0 || b.giveWay > 0);
}

/** Records a move of the enemy from `from` for the walk animation. */
function noteMove(e: Enemy, from: Vec2): void {
  const d = dist(e.pos, from);
  if (d > 0) {
    e.moved = true;
    e.walk += d;
  }
}

/**
 * Walks one tick along `e.path` (or backs away while giving way), opening unlocked doors on the way and keeping track
 * of other enemies holding it up. `goal` is where the path leads, for the repath around a blocker. Returns true when
 * the enemy is stuck behind another enemy (see unblock).
 */
function advance(world: World, e: Enemy, goal: Vec2): boolean {
  const step = ENEMY_SPEED[e.kind] * DT;
  const from = { x: e.pos.x, y: e.pos.y };

  if (e.giveWay > 0) {
    e.giveWay = Math.max(0, e.giveWay - DT);
    const b = byId(world, e.blockedBy);
    if (b) {
      const dx = e.pos.x - b.pos.x;
      const dy = e.pos.y - b.pos.y;
      const d = Math.hypot(dx, dy);
      if (d > 0) {
        e.angle = Math.atan2(dy, dx);
        moveEnemyBy(world, e, (dx / d) * step, (dy / d) * step);
      }
    }
    if (e.giveWay === 0) e.blockedBy = undefined;
    noteMove(e, from);
    return false;
  }

  const node = e.path[0];
  if (!node) return false;
  const nx = Math.floor(node.x);
  const ny = Math.floor(node.y);
  const door = doorAt(world, nx, ny);
  if (door && !isPassable(world, nx, ny)) {
    if (door.lock !== 'none') {
      // A locked door closed on the planned path (it was open when planned): drop the path and plan again.
      dropPath(e);
      return false;
    }
    if (dist(e.pos, node) <= DOOR_REACH && (door.state === 'closed' || door.state === 'closing')) openDoor(world, door);
  }

  const dx = node.x - e.pos.x;
  const dy = node.y - e.pos.y;
  const d = Math.hypot(dx, dy);
  let blocker: ReturnType<typeof moveEnemyBy> = undefined;
  if (d > 0) {
    const len = Math.min(d, step);
    e.angle = Math.atan2(dy, dx);
    blocker = moveEnemyBy(world, e, (dx / d) * len, (dy / d) * len);
  }
  if (dist(e.pos, node) <= ARRIVE_EPS) {
    e.pos.x = node.x;
    e.pos.y = node.y;
    e.path.shift();
  }
  noteMove(e, from);

  // No progress without an actor in the way: a wall or a pushwall come to rest across the path. Waiting at an
  // unlocked door that is opening is progress enough (it becomes passable within half a second).
  const waitingForDoor = door !== undefined && door.lock === 'none' && door.state === 'opening';
  if (blocker === undefined && !waitingForDoor && dist(e.pos, from) < STALL_EPS) {
    e.stall += DT;
    if (e.stall > BLOCKED_REPATH_TIME) dropPath(e);
  } else {
    e.stall = 0;
  }

  if (typeof blocker === 'number') {
    e.blocked += DT;
    e.blockedBy = blocker;
    if (e.blocked > BLOCKED_REPATH_TIME) return unblock(world, e, goal);
  } else {
    e.blocked = 0;
    e.blockedBy = undefined;
  }
  return false;
}

/**
 * Forgets the current path and allows an immediate search for a new one (chase and patrol plan again). Any jam
 * bookkeeping goes with it (R11m), so an enemy without a path never counts as pushing (see isPushing).
 */
function dropPath(e: Enemy): void {
  e.path = [];
  e.repath = 0;
  e.stall = 0;
  e.blocked = 0;
  e.blockedBy = undefined;
}

function patrol(world: World, e: Enemy): void {
  const n = e.patrol.length;
  if (n === 0) return;
  if (e.path.length === 0 && e.giveWay === 0) {
    let wp = e.patrol[e.patrolIdx]!;
    if (dist(e.pos, wp) <= ARRIVE_EPS) {
      if (n === 1) return;
      e.patrolIdx = nextWaypoint(e, e.patrolIdx);
      wp = e.patrol[e.patrolIdx]!;
    }
    if (e.repath > 0) return;
    e.repath = REPATH_INTERVAL;
    const path = findPath(world, e.pos, wp);
    if (path === null) {
      // Unreachable for now (a locked door, a pushwall in the way): try the next waypoint on a later tick.
      e.patrolIdx = nextWaypoint(e, e.patrolIdx);
      return;
    }
    e.path = path.length > 0 ? path : [{ x: wp.x, y: wp.y }];
  }
  if (advance(world, e, e.patrol[e.patrolIdx]!)) {
    e.patrolIdx = nextWaypoint(e, e.patrolIdx);
    e.path = [];
  }
}

function alerted(world: World, e: Enemy): void {
  // Strictly greater: the reaction time must have fully passed before this tick.
  if (e.stateTime > e.reaction) {
    startChase(e);
    return;
  }
  // Turn to the player only while it is in sight (R11n); otherwise keep facing where it was last seen.
  const p = world.player.pos;
  if (lineOfSight(world, e.pos, p)) {
    e.angle = angleTo(e.pos, p);
    e.lastSeen = { x: p.x, y: p.y };
  }
}

function chase(world: World, e: Enemy): void {
  const p = world.player.pos;
  const sees = canSee(world, e);
  if (sees) {
    e.lastSeen = { x: p.x, y: p.y };
    // A guard or soldier with its cooldown ready and the player in range stops to shoot (R12b).
    if (tryStartAttack(world, e)) return;
  }

  // A dog closes in to bite range (R12c); the others hold at CHASE_HOLD_DIST.
  const hold = e.kind === 'dog' ? DOG_MELEE_RANGE : CHASE_HOLD_DIST;
  if (dist(e.pos, p) <= hold && lineOfSight(world, e.pos, p)) {
    // Close enough to fight: hold the position, face the player.
    e.angle = angleTo(e.pos, p);
    e.blocked = 0;
    e.blockedBy = undefined;
    e.giveWay = 0;
    e.stall = 0;
    if (e.kind === 'dog') dogBite(world, e);
    return;
  }

  const target = sees ? p : e.lastSeen;
  if (!target) {
    setState(e, 'search');
    return;
  }
  if (!sees && e.path.length === 0 && e.giveWay === 0 && sameTile(e.pos, target)) {
    setState(e, 'search');
    return;
  }

  const goal = centreOf(target);
  const last = e.path[e.path.length - 1];
  const stale = last === undefined || !sameTile(last, goal);
  if (stale && e.repath <= 0 && e.giveWay === 0) {
    e.repath = REPATH_INTERVAL;
    const path = findPath(world, e.pos, goal);
    if (path === null) {
      e.path = [];
      if (!sees) setState(e, 'search');
      return;
    }
    e.path = path.length > 0 ? path : [goal];
  }
  if (advance(world, e, goal) && !sees) setState(e, 'search');
}

function search(world: World, e: Enemy): void {
  if (canSee(world, e)) {
    const p = world.player.pos;
    e.lastSeen = { x: p.x, y: p.y };
    startChase(e);
    return;
  }
  if (e.stateTime >= SEARCH_TIME) {
    setState(e, 'stand');
    return;
  }
  e.angle = normAngle(e.angle + SEARCH_TURN_SPEED * DT);
}

/**
 * One AI tick for every enemy, in id order (R11d): perception, state transitions and movement. Partners alarmed by
 * an enemy this tick become alerted after all enemies have run, in the order they were alarmed.
 */
export function updateEnemies(world: World): void {
  const alarmed: Enemy[] = [];
  for (const e of world.enemies) {
    e.moved = false;
    if (e.state === 'dead') continue;
    const before = e.state;
    e.repath = Math.max(0, e.repath - DT);
    e.cooldown = Math.max(0, e.cooldown - DT);
    switch (e.state) {
      case 'stand':
      case 'patrol':
        if (canSee(world, e)) {
          becomeAlerted(world, e);
          const partner = byId(world, e.partner);
          if (partner) alarmed.push(partner);
        } else if (e.state === 'patrol') {
          patrol(world, e);
        }
        break;
      case 'alerted':
        alerted(world, e);
        break;
      case 'chase':
        chase(world, e);
        break;
      case 'search':
        search(world, e);
        break;
      case 'attack':
        updateAttack(world, e);
        break;
      case 'pain':
        updatePain(e);
        break;
      default:
        // 'runToAlarm' arrives with Task 13.
        break;
    }
    if (e.state === before) e.stateTime += DT;
  }
  for (const p of alarmed) {
    if (p.state === 'stand' || p.state === 'patrol' || p.state === 'search') becomeAlerted(world, p);
  }
}
