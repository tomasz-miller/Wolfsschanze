import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { DT } from '../../src/core/fixedStep';
import { movePlayer, movePlayerBy } from '../../src/sim/movement';
import { PLAYER_RADIUS, PLAYER_SNEAK_SPEED, PLAYER_SPEED } from '../../src/sim/tuning';
import type { Command } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

function room(grid: string[], px: number, py: number, objects: LevelObject[] = [], facing: 'N' | 'E' | 'S' | 'W' = 'E') {
  return parseLevel({ id: 't', name: 'T', grid, objects, player: { x: px, y: py, facing } });
}

const BIG = [
  '###########',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '#.........#',
  '###########',
];

function run(world: ReturnType<typeof createWorld>, cmd: Command, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(world, cmd);
}

describe('createWorld', () => {
  it('places the player at tile centre with facing angle', () => {
    const w = createWorld(room(BIG, 3, 2, [], 'S'), 1, DEFAULT_LOADOUT);
    expect(w.player.pos).toEqual({ x: 3.5, y: 2.5 });
    expect(w.player.angle).toBeCloseTo(Math.PI / 2, 12);
    expect(w.status).toBe('playing');
    expect(w.tick).toBe(0);
  });

  it('copies loadout arrays', () => {
    const w = createWorld(room(BIG, 1, 1), 1, DEFAULT_LOADOUT);
    w.player.weapons.push('lmg');
    expect(DEFAULT_LOADOUT.weapons).toEqual(['knife', 'pistol']);
  });

  it('builds doors, pushwalls, enemies, lights, pickups and stats', () => {
    const level = parseLevel({
      id: 't',
      name: 'T',
      grid: ['#######', '#.D.B.#', '#.P.I.#', '#######'],
      objects: [
        { type: 'enemy', kind: 'guard', x: 1.5, y: 1.5, facing: 'W' },
        { type: 'enemy', kind: 'dog', x: 3.5, y: 1.5, facing: 'N', patrol: [{ x: 3.5, y: 2.5 }] },
        { type: 'boss', id: 'ratzenhuber', x: 5.5, y: 2.5, facing: 'W', arena: { x0: 1, y0: 1, x1: 5, y1: 2 } },
        { type: 'light', color: 'warm', mode: 'broken', x: 1.5, y: 2.5 },
        { type: 'light', color: 'red', mode: 'steady', x: 5.5, y: 1.5 },
        { type: 'pickup', kind: 'medkit', x: 3.5, y: 2.5 },
      ],
      player: { x: 1, y: 2, facing: 'E' },
    });
    const w = createWorld(level, 5, DEFAULT_LOADOUT);
    expect(w.doors.map((d) => [d.x, d.y, d.lock])).toEqual([
      [2, 1, 'none'],
      [4, 1, 'brass'],
      [4, 2, 'iron'],
    ]);
    expect(w.pushwalls).toHaveLength(1);
    expect(w.enemies.map((e) => [e.id, e.kind, e.health, e.state])).toEqual([
      [0, 'guard', 25, 'stand'],
      [1, 'dog', 15, 'patrol'],
      [2, 'boss', 400, 'stand'],
    ]);
    expect(w.lights).toEqual([
      { id: 0, broken: true },
      { id: 1, broken: false },
    ]);
    expect(w.pickups).toEqual([{ kind: 'medkit', pos: { x: 3.5, y: 2.5 }, taken: false }]);
    expect(w.stats).toEqual({ kills: 0, enemies: 3, secrets: 0, secretsTotal: 1 });
  });
});

describe('movement', () => {
  it('moves forward at PLAYER_SPEED', () => {
    const w = createWorld(room(BIG, 1, 3), 1, DEFAULT_LOADOUT); // facing east, 9 free tiles
    const x0 = w.player.pos.x;
    run(w, { ...IDLE, forward: 1 }, 60);
    expect(w.player.pos.x - x0).toBeCloseTo(PLAYER_SPEED, 6);
    expect(w.player.pos.y).toBeCloseTo(3.5, 9);
    expect(w.tick).toBe(60);
  });

  it('sneak moves at PLAYER_SNEAK_SPEED and marks the player as sneaking only on a sneaking move', () => {
    expect(PLAYER_SNEAK_SPEED).toBe(1.5);
    const w = createWorld(room(BIG, 1, 3), 1, DEFAULT_LOADOUT); // facing east
    const x0 = w.player.pos.x;
    movePlayer(w, { ...IDLE, forward: 1, sneak: true });
    expect(w.player.pos.x - x0).toBeCloseTo(PLAYER_SNEAK_SPEED * DT, 12);
    expect(w.player.sneaking).toBe(true);

    const x1 = w.player.pos.x;
    movePlayer(w, { ...IDLE, forward: 1 });
    expect(w.player.pos.x - x1).toBeCloseTo(PLAYER_SPEED * DT, 12);
    expect(w.player.sneaking).toBeUndefined();
    expect('sneaking' in w.player).toBe(false);

    movePlayer(w, { ...IDLE, forward: 1, sneak: true });
    expect(w.player.sneaking).toBe(true);
    movePlayer(w, IDLE); // standing still
    expect('sneaking' in w.player).toBe(false);

    movePlayer(w, { ...IDLE, forward: 1, sneak: true });
    movePlayer(w, { ...IDLE, sneak: true }); // sneak held while standing still
    expect('sneaking' in w.player).toBe(false);
  });

  it('a sneaking move into a wall does not mark the player as sneaking', () => {
    const w = createWorld(room(BIG, 9, 3), 1, DEFAULT_LOADOUT); // facing east, against the east wall after a step
    run(w, { ...IDLE, forward: 1 }, 60);
    movePlayer(w, { ...IDLE, forward: 1, sneak: true });
    expect(w.player.moved).toBe(false);
    expect('sneaking' in w.player).toBe(false);
  });

  it('strafe is perpendicular (right of east is south)', () => {
    const w = createWorld(room(BIG, 3, 1), 1, DEFAULT_LOADOUT);
    run(w, { ...IDLE, strafe: 1 }, 30);
    expect(w.player.pos.x).toBeCloseTo(3.5, 9);
    expect(w.player.pos.y - 1.5).toBeCloseTo(PLAYER_SPEED / 2, 6);
  });

  it('diagonal input is not faster than PLAYER_SPEED', () => {
    const w = createWorld(room(BIG, 2, 2), 1, DEFAULT_LOADOUT);
    run(w, { ...IDLE, forward: 1, strafe: 1 }, 30);
    const d = Math.hypot(w.player.pos.x - 2.5, w.player.pos.y - 2.5);
    expect(d).toBeCloseTo(PLAYER_SPEED / 2, 6);
  });

  it('turn is added to the angle and normalized', () => {
    const w = createWorld(room(BIG, 2, 2, [], 'W'), 1, DEFAULT_LOADOUT);
    step(w, { ...IDLE, turn: 0.5 });
    expect(w.player.angle).toBeCloseTo(Math.PI + 0.5 - 2 * Math.PI, 12);
  });

  it('slides along wall', () => {
    const w = createWorld(room(BIG, 9, 2), 1, DEFAULT_LOADOUT);
    w.player.angle = Math.PI / 4; // south-east, into the east wall (contact at x = 10 - radius)
    run(w, { ...IDLE, forward: 1 }, 60);
    expect(w.player.pos.x).toBeCloseTo(10 - PLAYER_RADIUS, 9);
    const expectedDy = PLAYER_SPEED * DT * Math.sin(Math.PI / 4) * 60;
    expect(Math.abs(w.player.pos.y - 2.5 - expectedDy)).toBeLessThan(expectedDy * 0.01);
  });

  it('stops exactly at wall face', () => {
    const w = createWorld(room(BIG, 1, 3), 1, DEFAULT_LOADOUT);
    run(w, { ...IDLE, forward: 1 }, 200);
    expect(w.player.pos.x).toBeCloseTo(10 - PLAYER_RADIUS, 9);
    expect(w.player.pos.y).toBeCloseTo(3.5, 9);
  });

  it('fast movement never enters wall', () => {
    const w = createWorld(room(BIG, 5, 3), 1, DEFAULT_LOADOUT);
    w.player.angle = Math.PI / 4; // into the south-east corner
    const cmd: Command = { ...IDLE, forward: 1 };
    for (let i = 0; i < 600; i++) {
      step(w, cmd);
      const { x, y } = w.player.pos;
      expect(w.grid.tile(Math.floor(x), Math.floor(y))).toBe('empty');
      expect(x).toBeGreaterThanOrEqual(1 + PLAYER_RADIUS - 1e-9);
      expect(x).toBeLessThanOrEqual(10 - PLAYER_RADIUS + 1e-9);
      expect(y).toBeGreaterThanOrEqual(1 + PLAYER_RADIUS - 1e-9);
      expect(y).toBeLessThanOrEqual(7 - PLAYER_RADIUS + 1e-9);
    }
    expect(Math.abs(w.player.pos.x - (10 - PLAYER_RADIUS))).toBeLessThan(0.01);
    expect(Math.abs(w.player.pos.y - (7 - PLAYER_RADIUS))).toBeLessThan(0.01);
  });

  it('large displacement uses sub-steps: no tunnelling, exact contact', () => {
    const w = createWorld(room(BIG, 8, 3), 1, DEFAULT_LOADOUT);
    movePlayerBy(w, 1.5, 0);
    expect(w.player.pos.x).toBeCloseTo(10 - PLAYER_RADIUS, 9);
    expect(w.player.pos.y).toBeCloseTo(3.5, 9);

    const thin = createWorld(room(['#######', '#..#..#', '#######'], 1, 1), 1, DEFAULT_LOADOUT);
    movePlayerBy(thin, 4, 0);
    expect(thin.player.pos.x).toBeCloseTo(3 - PLAYER_RADIUS, 9);
  });

  it('slides past convex corner', () => {
    const grid = [
      '###########',
      '#.........#',
      '#.........#',
      '#.........#',
      '#....#....#',
      '#.........#',
      '#.........#',
      '#.........#',
      '###########',
    ];
    for (const a of [0.75, 0.785, 0.82]) {
      const w = createWorld(room(grid, 1, 1), 1, DEFAULT_LOADOUT);
      // Aim at the pillar's north-west corner (5, 4) from 3 tiles away.
      w.player.pos = { x: 5 - 3 * Math.cos(a), y: 4 - 3 * Math.sin(a) };
      w.player.angle = a;
      run(w, { ...IDLE, forward: 1 }, 180);
      const { x, y } = w.player.pos;
      expect(x >= 6.25 - 1e-9 || y >= 5.25 - 1e-9).toBe(true);
    }
  });

  it('overlapping a closed door, moving away does not tunnel', () => {
    const east = createWorld(room(['#####', '#.D.#', '#####'], 1, 1), 1, DEFAULT_LOADOUT);
    east.player.pos = { x: 3.1, y: 1.5 }; // box [2.85, 3.35] overlaps the door tile by 0.15
    movePlayerBy(east, 0.05, 0);
    expect(east.player.pos.x).toBeCloseTo(3.15, 9);
    expect(east.player.pos.x).toBeGreaterThan(3);

    const west = createWorld(room(['#####', '#.D.#', '#####'], 1, 1), 1, DEFAULT_LOADOUT);
    west.player.pos = { x: 1.9, y: 1.5 };
    movePlayerBy(west, -0.05, 0);
    expect(west.player.pos.x).toBeCloseTo(1.85, 9);
    expect(west.player.pos.x).toBeLessThan(2);
  });

  it('overlapping wall, moving into it does not advance', () => {
    const grid = ['#####', '#.#.#', '#####'];
    const west = createWorld(room(grid, 1, 1), 1, DEFAULT_LOADOUT);
    west.player.pos = { x: 1.9, y: 1.5 }; // overlaps wall tile 2 from the west
    movePlayerBy(west, 0.05, 0);
    expect(west.player.pos.x).toBeCloseTo(1.9, 9);

    const east = createWorld(room(grid, 3, 1), 1, DEFAULT_LOADOUT);
    east.player.pos = { x: 3.1, y: 1.5 }; // overlaps wall tile 2 from the east
    movePlayerBy(east, -0.05, 0);
    expect(east.player.pos.x).toBeCloseTo(3.1, 9);
  });

  it('door tile blocks until open >= 0.9', () => {
    const level = room(['#####', '#.D.#', '#####'], 1, 1);
    const w = createWorld(level, 1, DEFAULT_LOADOUT);
    run(w, { ...IDLE, forward: 1 }, 60);
    expect(w.player.pos.x).toBeLessThanOrEqual(2 - PLAYER_RADIUS + 1e-9);
    const door = w.doors[0];
    if (!door) throw new Error('no door');
    door.open = 0.89;
    run(w, { ...IDLE, forward: 1 }, 30);
    expect(w.player.pos.x).toBeLessThan(2);
    door.open = 0.9;
    run(w, { ...IDLE, forward: 1 }, 60);
    expect(w.player.pos.x).toBeGreaterThan(3);
  });

  it('solid decor blocks movement, non-solid does not', () => {
    const solid = createWorld(
      room(['#######', '#.....#', '#######'], 1, 1, [{ type: 'decor', sprite: 'barrel', x: 3.5, y: 1.5, solid: true }]),
      1,
      DEFAULT_LOADOUT,
    );
    run(solid, { ...IDLE, forward: 1 }, 120);
    expect(solid.player.pos.x).toBeCloseTo(3.5 - 0.35625 / 2 - PLAYER_RADIUS, 9);

    const soft = createWorld(
      room(['#######', '#.....#', '#######'], 1, 1, [{ type: 'decor', sprite: 'barrel', x: 3.5, y: 1.5, solid: false }]),
      1,
      DEFAULT_LOADOUT,
    );
    run(soft, { ...IDLE, forward: 1 }, 120);
    expect(soft.player.pos.x).toBeGreaterThan(4);
  });

  it('step does nothing when status is not playing', () => {
    const w = createWorld(room(BIG, 1, 3), 1, DEFAULT_LOADOUT);
    w.status = 'dead';
    run(w, { ...IDLE, forward: 1, turn: 0.3 }, 10);
    expect(w.tick).toBe(0);
    expect(w.player.pos).toEqual({ x: 1.5, y: 3.5 });
    expect(w.player.angle).toBe(0);
  });

  it('takeEvents drains events', () => {
    const w = createWorld(room(BIG, 1, 3), 1, DEFAULT_LOADOUT);
    w.events.push({ t: 'alarm' });
    const first = takeEvents(w);
    expect(first).toEqual([{ t: 'alarm' }]);
    expect(w.events).toEqual([]);
    expect(takeEvents(w)).toEqual([]);
  });
});
