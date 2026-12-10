import { DT } from '../../../core/fixedStep';
import { angleTo } from '../../../core/math';
import type { Vec2 } from '../../../core/math';
import { newEnemy } from '../../enemy';
import { flood } from '../../flood';
import { moveEnemyBy } from '../../movement';
import {
  BLOCKED_REPATH_TIME,
  BOSS_DOG_INTERVAL,
  BOSS_DOGS_ALIVE,
  BOSS_DOGS_TOTAL,
  CHASE_HOLD_DIST,
  ENEMY_RADIUS,
  ENEMY_SPEED,
  MAX_PATH_NODES,
  PLAYER_RADIUS,
  REPATH_INTERVAL,
} from '../../tuning';
import type { BossState, Enemy, World } from '../../types';
import { tryStartAttack, updateAttack } from '../combat';
import { findPath, isWalkable } from '../pathfind';
import { canSee, lineOfSight } from '../perception';
import { activateBoss } from '../state';

/** Distance at which a path node counts as reached (the boss is then snapped onto it). */
const ARRIVE_EPS = 1e-6;
/** A tick's movement shorter than this counts as no progress. */
const STALL_EPS = 1e-6;
/** Ticks between two periodic dog releases, counted from the activation tick. */
const DOG_TICKS = Math.round(BOSS_DOG_INTERVAL / DT);

type Arena = BossState['arena'];

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const sameTile = (a: Vec2, b: Vec2): boolean => Math.floor(a.x) === Math.floor(b.x) && Math.floor(a.y) === Math.floor(b.y);
const inArena = (a: Arena, x: number, y: number): boolean => x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1;

/** Empty floor inside the arena (doors excluded: the boss never opens one). The filter for his path searches. */
const arenaFloor = (world: World, a: Arena, x: number, y: number): boolean =>
  inArena(a, x, y) && world.grid.tile(x, y) === 'empty';

/** True if a circle of radius `r` at `c` overlaps tile (x, y). */
function circleOverlapsTile(c: Vec2, r: number, x: number, y: number): boolean {
  const nx = Math.min(Math.max(c.x, x), x + 1);
  const ny = Math.min(Math.max(c.y, y), y + 1);
  return (c.x - nx) ** 2 + (c.y - ny) ** 2 < r * r;
}

/**
 * Where the boss heads (R16b): the player's tile while it is arena floor he can reach, otherwise the reachable arena
 * tile whose centre is nearest the player (row-major order on a tie). Reachable means walkable arena floor connected
 * to his own tile through such tiles, so an arena split by walls cannot leave him planning a path that does not exist.
 */
function arenaGoal(world: World, b: Enemy, a: Arena): Vec2 {
  const { width, height } = world.grid;
  const reach = flood(world, b.pos, width * height, (x, y) => arenaFloor(world, a, x, y) && isWalkable(world, x, y));
  const p = world.player.pos;
  const px = Math.floor(p.x);
  const py = Math.floor(p.y);
  if (inArena(a, px, py) && reach[py * width + px]! >= 0) return { x: px + 0.5, y: py + 0.5 };
  let best = { x: Math.floor(b.pos.x) + 0.5, y: Math.floor(b.pos.y) + 0.5 };
  let bestD = Infinity;
  for (let y = a.y0; y <= a.y1; y++) {
    for (let x = a.x0; x <= a.x1; x++) {
      if (reach[y * width + x]! < 0) continue;
      const c = { x: x + 0.5, y: y + 0.5 };
      const d = dist(c, p);
      if (d < bestD) {
        best = c;
        bestD = d;
      }
    }
  }
  return best;
}

/**
 * The free arena tile nearest the boss for a new dog (R16d): walkable empty floor (no solid decor), not the player's
 * tile, and overlapped by no living actor's circle. Ties go to the first tile in row-major order.
 */
function dogTile(world: World, b: Enemy, a: Arena): Vec2 | undefined {
  const p = world.player.pos;
  let best: Vec2 | undefined;
  let bestD = Infinity;
  for (let y = a.y0; y <= a.y1; y++) {
    for (let x = a.x0; x <= a.x1; x++) {
      if (!arenaFloor(world, a, x, y) || !isWalkable(world, x, y)) continue;
      if ((Math.floor(p.x) === x && Math.floor(p.y) === y) || circleOverlapsTile(p, PLAYER_RADIUS, x, y)) continue;
      if (world.enemies.some((e) => e.state !== 'dead' && circleOverlapsTile(e.pos, ENEMY_RADIUS, x, y))) continue;
      const c = { x: x + 0.5, y: y + 0.5 };
      const d = dist(c, b.pos);
      if (d < bestD) {
        best = c;
        bestD = d;
      }
    }
  }
  return best;
}

/**
 * Dog release (R16d). Every DOG_TICKS after the activation tick one more dog falls due while fewer than
 * BOSS_DOGS_ALIVE of his are alive or owed (activation itself owes BOSS_DOGS_ALIVE). Owed dogs are released at once,
 * each on dogTile; with no free tile they wait for a later tick. Never more than BOSS_DOGS_ALIVE alive, never more than
 * BOSS_DOGS_TOTAL in all. A dog is a normal enemy that chases the player from the start (`owner` = the boss), counts in
 * `stats.enemies` and barks.
 */
function releaseDogs(world: World, b: Enemy, s: BossState): void {
  const alive = (): number => world.enemies.filter((e) => e.owner === b.id && e.state !== 'dead').length;
  const since = world.tick - s.activeTick;
  if (since > 0 && since % DOG_TICKS === 0 && alive() + s.dogsOwed < BOSS_DOGS_ALIVE) s.dogsOwed++;
  while (s.dogsOwed > 0) {
    if (s.dogsReleased >= BOSS_DOGS_TOTAL || alive() >= BOSS_DOGS_ALIVE) {
      s.dogsOwed = 0;
      return;
    }
    const tile = dogTile(world, b, s.arena);
    if (!tile) return;
    const p = world.player.pos;
    const id = world.enemies.reduce((m, e) => Math.max(m, e.id), -1) + 1;
    const dog = newEnemy(id, 'dog', tile.x, tile.y, angleTo(tile, p), 'chase', []);
    dog.owner = b.id;
    dog.lastSeen = { x: p.x, y: p.y };
    world.enemies.push(dog);
    world.stats.enemies++;
    world.events.push({ t: 'bark', enemy: dog.id });
    s.dogsOwed--;
    s.dogsReleased++;
  }
}

/**
 * Walks one tick along `b.path` at ENEMY_SPEED.boss. With no progress for BLOCKED_REPATH_TIME (another actor in the
 * way) the path is dropped and planned again, around the enemy that held him up (`blockedBy`).
 */
function walk(world: World, b: Enemy): void {
  const node = b.path[0];
  if (!node) return;
  const from = { x: b.pos.x, y: b.pos.y };
  const dx = node.x - b.pos.x;
  const dy = node.y - b.pos.y;
  const d = Math.hypot(dx, dy);
  let blocker: ReturnType<typeof moveEnemyBy> = undefined;
  if (d > 0) {
    const len = Math.min(d, ENEMY_SPEED.boss * DT);
    b.angle = Math.atan2(dy, dx);
    blocker = moveEnemyBy(world, b, (dx / d) * len, (dy / d) * len);
  }
  if (dist(b.pos, node) <= ARRIVE_EPS) {
    b.pos.x = node.x;
    b.pos.y = node.y;
    b.path.shift();
  }
  const moved = dist(b.pos, from);
  if (moved > 0) {
    b.moved = true;
    b.walk += moved;
  }
  if (moved >= STALL_EPS) {
    b.stall = 0;
    b.blockedBy = undefined;
    return;
  }
  b.stall += DT;
  b.blockedBy = typeof blocker === 'number' ? blocker : undefined;
  if (b.stall > BLOCKED_REPATH_TIME) {
    b.path = [];
    b.repath = 0;
    b.stall = 0;
  }
}

/**
 * Active boss outside an attack (R16b): shoots like a guard when he sees the player within range with his cooldown
 * ready (tryStartAttack, BOSS_PISTOL); holds and faces the player within CHASE_HOLD_DIST with line of sight; otherwise
 * walks towards arenaGoal on arena floor only (findPath with an arena filter), and once there holds facing the player.
 * He always knows where the player is.
 */
function fight(world: World, b: Enemy, s: BossState): void {
  const p = world.player.pos;
  if (canSee(world, b) && tryStartAttack(world, b)) return;
  const goal = arenaGoal(world, b, s.arena);
  const atGoal = b.path.length === 0 && sameTile(b.pos, goal);
  if (atGoal || (dist(b.pos, p) <= CHASE_HOLD_DIST && lineOfSight(world, b.pos, p))) {
    b.angle = angleTo(b.pos, p);
    b.stall = 0;
    return;
  }
  const last = b.path[b.path.length - 1];
  if ((last === undefined || !sameTile(last, goal)) && b.repath <= 0) {
    b.repath = REPATH_INTERVAL;
    const filter = (x: number, y: number): boolean => arenaFloor(world, s.arena, x, y);
    const blocker = b.blockedBy === undefined ? undefined : world.enemies.find((e) => e.id === b.blockedBy);
    const avoid = blocker ? { x: Math.floor(blocker.pos.x), y: Math.floor(blocker.pos.y) } : undefined;
    b.path =
      (avoid && findPath(world, b.pos, goal, MAX_PATH_NODES, avoid, filter)) ||
      findPath(world, b.pos, goal, MAX_PATH_NODES, undefined, filter) ||
      [];
  }
  walk(world, b);
}

/**
 * One tick of Hans Ratzenhuber, boss 1 (Task 16), called by updateEnemies instead of the general FSM (R16e). Inactive
 * he stands facing his spawn facing until the player's centre is in his arena or he sees the player (a heard shot and
 * a hit activate him elsewhere, see activateBoss); active for good, he releases his dogs (releaseDogs) and fights
 * (`attack` runs the guard's updateAttack, which returns him to `chase`). He never enters pain or the alarm states.
 */
export function updateRatzenhuber(world: World, b: Enemy): void {
  const s = b.boss;
  if (!s) return;
  if (!s.active) {
    const p = world.player.pos;
    if (!inArena(s.arena, Math.floor(p.x), Math.floor(p.y)) && !canSee(world, b)) return;
    activateBoss(world, b);
  }
  releaseDogs(world, b, s);
  if (b.state === 'attack') updateAttack(world, b);
  else fight(world, b, s);
}
