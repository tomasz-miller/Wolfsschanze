import { describe, expect, it } from 'vitest';
import { parseLevel, type ParsedLevel } from '../../src/level/parse';
import { validateLevel } from '../../src/level/validate';
import { FACING_ANGLE } from '../../src/level/facing';
import type { Facing, LevelObject, Tile } from '../../src/level/types';
import { BOSS_ARENA_LEVEL, CAMPAIGN, LEVEL_1, TEST_LEVEL } from '../../src/level/levels';
import { createWorld, DEFAULT_LOADOUT } from '../../src/sim/world';
import { canSee } from '../../src/sim/ai/perception';

describe('levels', () => {
  it('all levels validate with no issues', () => {
    for (const l of [TEST_LEVEL, BOSS_ARENA_LEVEL, LEVEL_1, ...CAMPAIGN]) {
      expect({ id: l.id, issues: validateLevel(parseLevel(l)) }).toEqual({ id: l.id, issues: [] });
    }
  });

  it('the campaign is level 1 alone', () => {
    expect(CAMPAIGN).toEqual([LEVEL_1]);
  });
});

describe('level 1 (Gatehouse)', () => {
  // Parsed lazily, so a missing level fails each test rather than the suite.
  let parsed: ParsedLevel | undefined;
  const lvl = (): ParsedLevel => (parsed ??= parseLevel(LEVEL_1));
  const tile = (x: number, y: number): Tile | undefined => lvl().tiles[y * lvl().width + x];
  const objects = (type: LevelObject['type']): LevelObject[] => LEVEL_1.objects.filter((o) => o.type === type);

  /** 4-neighbour flood from the player start; pushwalls count as walls, doors as open. */
  const reachedFromStart = (): Uint8Array => {
    const { width, height } = lvl();
    const passable = (t: Tile | undefined): boolean =>
      t === 'empty' || t === 'door' || t === 'brassDoor' || t === 'ironDoor';
    const reached = new Uint8Array(width * height);
    const start = Math.floor(LEVEL_1.player.y) * width + Math.floor(LEVEL_1.player.x);
    reached[start] = 1;
    const queue = [start];
    for (let h = 0; h < queue.length; h++) {
      const c = queue[h]!;
      const cx = c % width;
      const cy = (c - cx) / width;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        if (reached[n] === 1 || !passable(tile(nx, ny))) continue;
        reached[n] = 1;
        queue.push(n);
      }
    }
    return reached;
  };

  it('fits in 40x40', () => {
    expect(lvl().width).toBeLessThanOrEqual(40);
    expect(lvl().height).toBeLessThanOrEqual(40);
  });

  it('level1 has boss with arena', () => {
    const bosses = objects('boss');
    expect(bosses).toHaveLength(1);
    const b = bosses[0]!;
    if (b.type !== 'boss') throw new Error('unreachable');
    const { x0, y0, x1, y1 } = b.arena;
    expect(b.x).toBeGreaterThanOrEqual(x0);
    expect(b.x).toBeLessThan(x1 + 1);
    expect(b.y).toBeGreaterThanOrEqual(y0);
    expect(b.y).toBeLessThan(y1 + 1);
    let elevatorOnRing = false;
    for (let y = y0 - 1; y <= y1 + 1; y++) {
      for (let x = x0 - 1; x <= x1 + 1; x++) {
        const onRing = x === x0 - 1 || x === x1 + 1 || y === y0 - 1 || y === y1 + 1;
        if (onRing && tile(x, y) === 'elevator') elevatorOnRing = true;
      }
    }
    expect(elevatorOnRing).toBe(true);
  });

  it('level1 has ≥2 back-facing enemies and ≥1 alarm switch', () => {
    // Enemy position -> the door tile the player enters that enemy's room through.
    const pairs: { enemy: { x: number; y: number; facing: Facing }; door: { x: number; y: number } }[] = [
      { enemy: { x: 12.5, y: 25.5, facing: 'E' }, door: { x: 5, y: 25 } }, // knife-lesson guard <- cellar door
      { enemy: { x: 5.5, y: 16.5, facing: 'N' }, door: { x: 7, y: 18 } }, // barracks soldier <- barracks door
    ];
    for (const { enemy, door } of pairs) {
      const e = LEVEL_1.objects.find((o) => o.type === 'enemy' && o.x === enemy.x && o.y === enemy.y);
      expect(e).toBeDefined();
      if (e === undefined || e.type !== 'enemy') throw new Error('unreachable');
      expect(e.facing).toBe(enemy.facing);
      expect(tile(door.x, door.y)).toBe('door');
      const a = FACING_ANGLE[e.facing];
      const dot = Math.cos(a) * (door.x + 0.5 - e.x) + Math.sin(a) * (door.y + 0.5 - e.y);
      expect(dot).toBeLessThan(0);
    }
    expect(lvl().tiles.filter((t) => t === 'alarmSwitch').length).toBeGreaterThanOrEqual(1);
  });

  it('level1 has ≥2 secrets', () => {
    expect(lvl().tiles.filter((t) => t === 'pushwall').length).toBeGreaterThanOrEqual(2);
    const reached = reachedFromStart();
    const hidden = (kind: string): number =>
      LEVEL_1.objects.filter(
        (o) => o.type === 'pickup' && o.kind === kind && reached[Math.floor(o.y) * lvl().width + Math.floor(o.x)] === 0,
      ).length;
    expect(hidden('medkit')).toBeGreaterThanOrEqual(2);
    expect(hidden('ammo')).toBeGreaterThanOrEqual(2);
  });

  it('level1 lights every floor tile within 4 tiles of a working warm lamp', () => {
    const { width, height } = lvl();
    const reached = reachedFromStart();
    const lamps = LEVEL_1.objects.filter((o) => o.type === 'light' && o.color === 'warm' && o.mode !== 'broken');
    // Clear line: no non-empty tile (wall, pushwall, elevator, switch, any door) on the segment, sampled every 0.01.
    const clear = (ax: number, ay: number, bx: number, by: number): boolean => {
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.01);
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n;
        const y = ay + ((by - ay) * i) / n;
        if (tile(Math.floor(x), Math.floor(y)) !== 'empty') return false;
      }
      return true;
    };
    const dark: string[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (tile(x, y) !== 'empty' || reached[y * width + x] === 0) continue;
        const cx = x + 0.5;
        const cy = y + 0.5;
        const lit = lamps.some((l) => Math.hypot(l.x - cx, l.y - cy) <= 4 && clear(cx, cy, l.x, l.y));
        if (!lit) dark.push(`(${x},${y})`);
      }
    }
    expect(dark, `${dark.length} floor tiles farther than 4 from a working warm lamp`).toEqual([]);
  });

  it('barracks pair: one sees the player at the door, the other has his back to it', () => {
    const world = createWorld(lvl(), 1, DEFAULT_LOADOUT);
    const inBarracks = (e: { pos: { x: number; y: number } }): boolean =>
      e.pos.x >= 3 && e.pos.x < 11 && e.pos.y >= 12 && e.pos.y < 18;
    const guard = world.enemies.find((e) => e.kind === 'guard' && inBarracks(e));
    const soldier = world.enemies.find((e) => e.kind === 'soldier' && inBarracks(e));
    if (guard === undefined || soldier === undefined) throw new Error('barracks pair missing');
    expect(guard.partner).toBe(soldier.id);
    expect(soldier.partner).toBe(guard.id);
    const door = world.doors.find((d) => d.x === 7 && d.y === 18)!;
    door.open = 1;
    door.state = 'open';
    door.timer = 1e9;
    world.player.pos = { x: 7.5, y: 17.5 };
    expect(canSee(world, guard)).toBe(true);
    expect(canSee(world, soldier)).toBe(false);
  });

  it('has 4 alert pairs', () => {
    const world = createWorld(lvl(), 1, DEFAULT_LOADOUT);
    const pairs = world.enemies.filter((e) => e.partner !== undefined && e.partner > e.id);
    expect(pairs).toHaveLength(4);
    for (const e of pairs) expect(world.enemies[e.partner!]!.partner).toBe(e.id);
    // The two lone guards (knife lesson, antechamber door) and two dogs (the store pair).
    expect(world.enemies.filter((e) => e.kind !== 'boss' && e.partner === undefined)).toHaveLength(2);
    expect(world.enemies.filter((e) => e.kind === 'dog')).toHaveLength(2);
  });

  it('has 36 warm lamps (2 flicker, 1 broken) and red alarm-only lamps', () => {
    const lights = LEVEL_1.objects.filter((o) => o.type === 'light');
    const warm = lights.filter((o) => o.color === 'warm');
    expect(warm).toHaveLength(36);
    expect(warm.filter((o) => o.mode === 'flicker')).toHaveLength(2);
    expect(warm.filter((o) => o.mode === 'broken')).toHaveLength(1);
    expect(lights.filter((o) => o.color === 'red' && o.alarmOnly === true).length).toBeGreaterThanOrEqual(1);
  });

  it('has the brass key, a brass door and the light machine gun', () => {
    const pickups = LEVEL_1.objects.filter((o) => o.type === 'pickup');
    expect(pickups.some((o) => o.kind === 'brassKey')).toBe(true);
    expect(lvl().tiles.filter((t) => t === 'brassDoor').length).toBeGreaterThanOrEqual(1);
    expect(pickups.some((o) => o.kind === 'lmg')).toBe(true);
  });
});
