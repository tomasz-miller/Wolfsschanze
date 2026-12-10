import { footprintInTile } from './decorFootprint';
import { LIGHT_MOUNT_MAX, LIGHT_MOUNT_MIN, lightMount } from './lightMount';
import type { ParsedLevel } from './parse';
import type { Tile } from './types';

export interface ValidationIssue {
  code:
    | 'EXIT_UNREACHABLE'
    | 'KEY_BEHIND_OWN_DOOR'
    | 'SECRET_UNREACHABLE'
    | 'NO_EXIT'
    | 'BOSS_ARENA_INVALID'
    | 'PATROL_UNREACHABLE'
    | 'DOOR_NOT_FRAMED'
    | 'LIGHT_NOT_ON_WALL'
    | 'DECOR_INVALID';
  message: string;
  x?: number;
  y?: number;
}

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Flags of the empty tiles that hold a solid decor object. Enemy paths never cross such a tile (walkableTile, which
 * accepts it only as a path goal); the player and moving enemies collide only with the object's footprint
 * (decorCollision.ts). DECOR_INVALID keeps every solid footprint inside its own tile, so blocking the whole tile here
 * never lets a flood pass where the sim would not. Like the sim, decor on any other tile blocks nothing (it is
 * reported as DECOR_INVALID instead).
 */
function solidDecorTiles(level: ParsedLevel): Uint8Array {
  const { width, height, tiles } = level;
  const mask = new Uint8Array(width * height);
  for (const o of level.source.objects) {
    if (o.type !== 'decor' || !o.solid) continue;
    const x = Math.floor(o.x);
    const y = Math.floor(o.y);
    if (x >= 0 && y >= 0 && x < width && y < height && tiles[y * width + x] === 'empty') mask[y * width + x] = 1;
  }
  return mask;
}

/**
 * 4-directional flood fill from (sx, sy) over tiles accepted by `passable` and not flagged in `blocked`. Returns
 * visited flags. The start tile always counts as visited.
 */
function flood(
  level: ParsedLevel,
  sx: number,
  sy: number,
  passable: (t: Tile) => boolean,
  blocked: Uint8Array,
): Uint8Array {
  const { width, height, tiles } = level;
  const seen = new Uint8Array(width * height);
  const stack: number[] = [sy * width + sx];
  seen[sy * width + sx] = 1;
  while (stack.length > 0) {
    const cur = stack.pop() as number;
    const cx = cur % width;
    const cy = (cur - cx) / width;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      if (seen[ni] === 1 || blocked[ni] === 1) continue;
      const t = tiles[ni];
      if (t === undefined || !passable(t)) continue;
      seen[ni] = 1;
      stack.push(ni);
    }
  }
  return seen;
}

/** Player-passable predicate: secrets open, locked doors only with the matching key. */
function playerPassable(brass: boolean, iron: boolean): (t: Tile) => boolean {
  return (t) =>
    t === 'empty' ||
    t === 'door' ||
    t === 'pushwall' ||
    (t === 'brassDoor' && brass) ||
    (t === 'ironDoor' && iron);
}

const enemyPassable = (t: Tile): boolean => t === 'empty' || t === 'door';

/**
 * Checks reachability and soft-lock conditions of a format-valid level.
 * Pure; returns all issues in a deterministic order (empty array = valid).
 */
export function validateLevel(level: ParsedLevel): ValidationIssue[] {
  const { width, height, tiles, source } = level;
  const issues: ValidationIssue[] = [];
  const tileOf = (v: number): number => Math.floor(v);
  const decor = solidDecorTiles(level);

  const keyTile = (kind: 'brassKey' | 'ironKey'): number[] =>
    source.objects.flatMap((o) =>
      o.type === 'pickup' && o.kind === kind ? [tileOf(o.y) * width + tileOf(o.x)] : [],
    );
  const brassKeys = keyTile('brassKey');
  const ironKeys = keyTile('ironKey');

  const sx = tileOf(source.player.x);
  const sy = tileOf(source.player.y);

  // Fixed point: locked doors open once their key tile is reachable.
  let hasBrass = false;
  let hasIron = false;
  let reach = flood(level, sx, sy, playerPassable(hasBrass, hasIron), decor);
  for (;;) {
    const nextBrass: boolean = hasBrass || brassKeys.some((i) => reach[i] === 1);
    const nextIron: boolean = hasIron || ironKeys.some((i) => reach[i] === 1);
    if (nextBrass === hasBrass && nextIron === hasIron) break;
    hasBrass = nextBrass;
    hasIron = nextIron;
    reach = flood(level, sx, sy, playerPassable(hasBrass, hasIron), decor);
  }

  // Exit.
  const hasElevator = tiles.includes('elevator');
  if (!hasElevator) {
    issues.push({ code: 'NO_EXIT', message: 'Level has no elevator tile' });
  } else {
    let exitReachable = false;
    for (let i = 0; i < tiles.length && !exitReachable; i++) {
      if (tiles[i] !== 'elevator') continue;
      const x = i % width;
      const y = (i - x) / width;
      exitReachable = DIRS.some(([dx, dy]) => isReached(reach, width, height, x + dx, y + dy));
    }
    if (!exitReachable) {
      issues.push({ code: 'EXIT_UNREACHABLE', message: 'No elevator is reachable from the player start' });
    }
  }

  // Keys sealed behind their own door type.
  const checkKeys = (kind: 'brassKey' | 'ironKey', idxs: number[]): ValidationIssue[] => {
    const withDoor = flood(
      level,
      sx,
      sy,
      kind === 'brassKey' ? playerPassable(true, hasIron) : playerPassable(hasBrass, true),
      decor,
    );
    const out: ValidationIssue[] = [];
    for (const i of idxs) {
      if (reach[i] === 1 || withDoor[i] !== 1) continue;
      const x = i % width;
      const y = (i - x) / width;
      out.push({
        code: 'KEY_BEHIND_OWN_DOOR',
        message: `${kind} is only reachable through its own door`,
        x,
        y,
      });
    }
    return out;
  };
  const keyIssues = [...checkKeys('brassKey', brassKeys), ...checkKeys('ironKey', ironKeys)].sort(
    (a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0),
  );
  issues.push(...keyIssues);

  // Secrets that can never be touched.
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== 'pushwall') continue;
    const x = i % width;
    const y = (i - x) / width;
    if (!DIRS.some(([dx, dy]) => isReached(reach, width, height, x + dx, y + dy))) {
      issues.push({ code: 'SECRET_UNREACHABLE', message: 'Pushwall has no reachable neighbour', x, y });
    }
  }

  // Boss arenas and enemy patrols, in object order.
  for (const o of source.objects) {
    if (o.type === 'boss') {
      const { x0, y0, x1, y1 } = o.arena;
      const bx = tileOf(o.x);
      const by = tileOf(o.y);
      const inGrid = x0 >= 0 && y0 >= 0 && x1 < width && y1 < height;
      const ordered = x0 <= x1 && y0 <= y1;
      const bossInside = bx >= x0 && bx <= x1 && by >= y0 && by <= y1;
      if (!(inGrid && ordered && bossInside)) {
        issues.push({
          code: 'BOSS_ARENA_INVALID',
          message: 'Boss arena is outside the grid, inverted, or does not contain the boss',
          x: bx,
          y: by,
        });
      }
    } else if (o.type === 'enemy' && o.patrol && o.patrol.length > 0) {
      const own = flood(level, tileOf(o.x), tileOf(o.y), enemyPassable, decor);
      for (const wp of o.patrol) {
        const wx = tileOf(wp.x);
        const wy = tileOf(wp.y);
        const ok = isReached(own, width, height, wx, wy) && tiles[wy * width + wx] === 'empty';
        if (!ok) {
          issues.push({
            code: 'PATROL_UNREACHABLE',
            message: 'Patrol waypoint is not an empty tile reachable by the enemy',
            x: wx,
            y: wy,
          });
        }
      }
    }
  }

  // Doors must slide into a frame: solid frame tiles on both sides of one axis, a passage on the other.
  const isFrame = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const t = tiles[y * width + x];
    return t === 'wall' || t === 'elevator' || t === 'alarmSwitch';
  };
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (t !== 'door' && t !== 'brassDoor' && t !== 'ironDoor') continue;
    const x = i % width;
    const y = (i - x) / width;
    const ns = isFrame(x, y - 1) && isFrame(x, y + 1);
    const ew = isFrame(x - 1, y) && isFrame(x + 1, y);
    const nsOpen = !isFrame(x, y - 1) && !isFrame(x, y + 1);
    const ewOpen = !isFrame(x - 1, y) && !isFrame(x + 1, y);
    if (!((ns && ewOpen) || (ew && nsOpen))) {
      issues.push({
        code: 'DOOR_NOT_FRAMED',
        message: 'Door needs wall tiles on both sides of one axis and a passage on the other',
        x,
        y,
      });
    }
  }

  // Every lamp hangs on a wall: no free-standing lights.
  for (const o of source.objects) {
    if (o.type !== 'light' || lightMount(level, o.x, o.y)) continue;
    issues.push({
      code: 'LIGHT_NOT_ON_WALL',
      message: `Light must sit in an empty tile ${LIGHT_MOUNT_MIN} to ${LIGHT_MOUNT_MAX} tiles from the face of a wall, elevator or alarm switch tile`,
      x: tileOf(o.x),
      y: tileOf(o.y),
    });
  }

  // Decor stands on empty floor, and solid decor never on a tile something else needs (a spawn, a pickup, a waypoint,
  // the tile in front of an alarm switch, where a runner must stand) nor with a footprint reaching out of its own tile.
  const taken = new Uint8Array(width * height);
  const take = (x: number, y: number): void => {
    const tx = tileOf(x);
    const ty = tileOf(y);
    if (tx >= 0 && ty >= 0 && tx < width && ty < height) taken[ty * width + tx] = 1;
  };
  take(source.player.x, source.player.y);
  for (const o of source.objects) {
    if (o.type === 'enemy' || o.type === 'boss' || o.type === 'pickup') take(o.x, o.y);
    if (o.type === 'enemy' && o.patrol) for (const wp of o.patrol) take(wp.x, wp.y);
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (tiles[y * width + x] !== 'alarmSwitch') continue;
      take(x + 1.5, y + 0.5);
      take(x + 0.5, y + 1.5);
      take(x - 0.5, y + 0.5);
      take(x + 0.5, y - 0.5);
    }
  }
  for (const o of source.objects) {
    if (o.type !== 'decor') continue;
    const x = tileOf(o.x);
    const y = tileOf(o.y);
    const onFloor = x >= 0 && y >= 0 && x < width && y < height && tiles[y * width + x] === 'empty';
    if (!onFloor) {
      issues.push({ code: 'DECOR_INVALID', message: `Decor '${o.sprite}' must stand on an empty tile`, x, y });
    } else if (o.solid && taken[y * width + x] === 1) {
      issues.push({
        code: 'DECOR_INVALID',
        message: `Solid decor '${o.sprite}' shares its tile with the player start, an enemy, a pickup, a patrol waypoint or an alarm switch front`,
        x,
        y,
      });
    } else if (o.solid && !footprintInTile(o)) {
      issues.push({
        code: 'DECOR_INVALID',
        message: `Solid decor '${o.sprite}' footprint must stay inside its tile`,
        x,
        y,
      });
    }
  }

  return issues;
}

function isReached(seen: Uint8Array, width: number, height: number, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < width && y < height && seen[y * width + x] === 1;
}
