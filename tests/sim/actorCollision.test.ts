import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { moveEnemyBy, movePlayerBy } from '../../src/sim/movement';
import { DOOR_HOLD, ENEMY_RADIUS, PLAYER_RADIUS } from '../../src/sim/tuning';
import type { Command, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step } from '../../src/sim/world';

const ROOM = ['##########', '#........#', '#........#', '#........#', '#........#', '##########'];
const FORWARD: Command = { ...IDLE, forward: 1 };
const PE = PLAYER_RADIUS + ENEMY_RADIUS;
const EE = 2 * ENEMY_RADIUS;
const EPS = 1e-9;

function mk(objects: LevelObject[], grid = ROOM, player = { x: 2, y: 2 }): World {
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'E' } }),
    1,
    DEFAULT_LOADOUT,
  );
}

const guard = (x: number, y: number, facing: 'N' | 'E' | 'S' | 'W' = 'E'): LevelObject => ({
  type: 'enemy',
  kind: 'guard',
  x,
  y,
  facing,
});
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('actor collisions', () => {
  it('player cannot walk through a living enemy', () => {
    // The guard faces away (east), so it does not notice the player walking up behind it.
    const w = mk([guard(5.5, 2.5, 'E')]);
    for (let i = 0; i < 120; i++) {
      step(w, FORWARD);
      expect(dist(w.player.pos, w.enemies[0]!.pos)).toBeGreaterThanOrEqual(PE - EPS);
    }
    expect(w.player.pos.x).toBeCloseTo(5.5 - PE, 9);
    expect(w.player.pos.y).toBe(2.5);
    expect(w.enemies[0]!.pos).toEqual({ x: 5.5, y: 2.5 });
  });

  it('player slides along an enemy', () => {
    const w = mk([guard(5.5, 2.5, 'E')]);
    w.player.pos = { x: 4.8, y: 2.3 };
    for (let i = 0; i < 100; i++) {
      movePlayerBy(w, 0.03, -0.01);
      expect(dist(w.player.pos, w.enemies[0]!.pos)).toBeGreaterThanOrEqual(PE - EPS);
    }
    // The y component is never obstructed (it moves away from the guard); x slides round the guard and past it.
    expect(w.player.pos.y).toBeCloseTo(1.3, 9);
    expect(w.player.pos.x).toBeGreaterThan(6);
  });

  it('player walks over a dead body', () => {
    const w = mk([guard(5.5, 2.5, 'E')]);
    w.enemies[0]!.state = 'dead';
    for (let i = 0; i < 100; i++) step(w, FORWARD);
    expect(w.player.pos.x).toBeGreaterThan(6.5);
  });

  it('starting inside an overlap: moving away is allowed, moving deeper is refused (no teleport)', () => {
    const w = mk([guard(5.5, 2.5, 'E')]);
    w.player.pos = { x: 5.2, y: 2.5 };
    movePlayerBy(w, 0.05, 0);
    expect(w.player.pos).toEqual({ x: 5.2, y: 2.5 });
    movePlayerBy(w, -0.05, 0);
    expect(w.player.pos.x).toBeCloseTo(5.15, 12);
  });

  it('enemy stops at the player', () => {
    const w = mk([guard(5.5, 2.5, 'W')], ROOM, { x: 2, y: 2 });
    const e = w.enemies[0]!;
    const before = { ...w.player.pos };
    for (let i = 0; i < 100; i++) {
      moveEnemyBy(w, e, -0.05, 0);
      expect(dist(e.pos, w.player.pos)).toBeGreaterThanOrEqual(PE - EPS);
    }
    expect(e.pos.x).toBeCloseTo(2.5 + PE, 9);
    expect(w.player.pos).toEqual(before);
  });

  it('enemies do not overlap', () => {
    const w = mk([guard(2.5, 2.5, 'E'), guard(6.5, 2.7, 'W')], ROOM, { x: 1, y: 4 });
    const [a, b] = w.enemies;
    for (let i = 0; i < 100; i++) {
      moveEnemyBy(w, a!, 0.05, 0.002);
      moveEnemyBy(w, b!, -0.05, 0);
      expect(dist(a!.pos, b!.pos)).toBeGreaterThanOrEqual(EE - EPS);
    }
    // A dead enemy no longer blocks.
    b!.state = 'dead';
    const x = a!.pos.x;
    moveEnemyBy(w, a!, 0.05, 0);
    expect(a!.pos.x).toBeCloseTo(x + 0.05, 12);
  });

  it('door stays open while an enemy stands in it', () => {
    const grid = ['#######', '#.D...#', '#######'];
    const w = mk([guard(4.5, 1.5, 'E')], grid, { x: 1, y: 1 });
    const e = w.enemies[0]!;
    e.pos = { x: 2.5, y: 1.5 }; // the parser forbids placing it inside the door tile
    step(w, { ...IDLE, use: true });
    for (let i = 0; i < 60 * (DOOR_HOLD + 3); i++) step(w, IDLE);
    expect(w.doors[0]!.state).toBe('open');
    expect(e.state).toBe('stand');
    e.pos = { x: 4.5, y: 1.5 };
    for (let i = 0; i < 3; i++) step(w, IDLE);
    expect(w.doors[0]!.state).toBe('closing');
  });
});
