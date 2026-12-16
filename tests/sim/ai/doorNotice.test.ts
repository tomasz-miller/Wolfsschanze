import { describe, expect, it } from 'vitest';
import { DT } from '../../../src/core/fixedStep';
import { angleTo } from '../../../src/core/math';
import type { Vec2 } from '../../../src/core/math';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { setState, startInvestigating } from '../../../src/sim/ai/state';
import { noticeDoor } from '../../../src/sim/noise';
import { DOOR_NOISE_DIST, SEARCH_TIME } from '../../../src/sim/tuning';
import type { AiState, Command, Enemy, SimEvent, World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../../src/sim/world';

// Two rooms joined by an unlocked door at (11,2); its N and S neighbours are walls, so the passage runs E-W. The player
// opens it from (12,2) facing west. (1,5) is a sealed pocket out of everyone's sight, where the player hides.
const DOORWAY = [
  '################',
  '#..........#...#',
  '#..........D...#',
  '#..........#...#',
  '################',
  '#.##############',
  '################',
];
const LOCKED = DOORWAY.map((r) => r.replace('D', 'B'));
const POCKET = { x: 1.5, y: 5.5 };
const WEST_FRONT = { x: 10.5, y: 2.5 };
const EAST_FRONT = { x: 12.5, y: 2.5 };
const DOOR_CENTRE = { x: 11.5, y: 2.5 };
// A door at (3,2) between two walls in its own row: open N and S, so the passage runs N-S. (1,2) is a gap in that row
// level with the door; the player opens it from (3,3) facing north.
const NS = ['#######', '#.....#', '#.#D#.#', '#.....#', '#######'];
// Ratzenhuber's arena test grid (tests/sim/ai/ratzenhuber.test.ts) with a narrower arena: x 5..9, door at (4,4).
const BOSS_GRID = [
  '##############',
  '#####........#',
  '#####........#',
  '#...#........#',
  '#...D........E',
  '#...#........#',
  '#####........#',
  '#####........#',
  '##############',
];

function mk(
  grid: string[],
  objects: LevelObject[],
  player: { x: number; y: number; facing?: 'N' | 'E' | 'S' | 'W' } = { x: 12, y: 2, facing: 'W' },
  seed = 11,
): World {
  const { facing = 'E', ...at } = player;
  const w = createWorld(parseLevel({ id: 't', name: 'T', grid, objects, player: { ...at, facing } }), seed, DEFAULT_LOADOUT);
  w.player.god = true;
  return w;
}

const guard = (
  x: number,
  y: number,
  facing: 'N' | 'E' | 'S' | 'W' = 'E',
  patrol?: { x: number; y: number }[],
): LevelObject => ({ type: 'enemy', kind: 'guard', x, y, facing, ...(patrol ? { patrol } : {}) });

const USE: Command = { ...IDLE, use: true };

function run(w: World, n: number, cmd: Command = IDLE): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const ticks = (s: number): number => Math.round(s / DT);
const e0 = (w: World): Enemy => w.enemies[0]!;

/** Steps until enemy 0 leaves `state` (at most `maxSec`), returning the ticks spent; fails if it never leaves. */
function ticksIn(w: World, state: AiState, maxSec = 20): number {
  let n = 0;
  while (e0(w).state === state && n < ticks(maxSec)) {
    run(w, 1);
    n++;
  }
  expect(e0(w).state).not.toBe(state);
  return n;
}

/** Enemy 0 is untouched: still standing with the given facing, no spot, no path. */
function expectUntouched(e: Enemy, angle: number): void {
  expect(e.state).toBe('stand');
  expect(e.angle).toBe(angle);
  expect(e.investigate).toBeUndefined();
  expect(e.path).toEqual([]);
}

describe('door noticed', () => {
  it('DOOR_NOISE_DIST is 6 tiles', () => {
    expect(DOOR_NOISE_DIST).toBe(6);
  });

  it('a guard 10 tiles away sees the player open the door: checks the tile before it, looks around, returns to post', () => {
    // 10 flood steps from the door: beyond DOOR_NOISE_DIST, so only sight counts.
    const w = mk(DOORWAY, [guard(1.5, 2.5, 'E')]);
    const home = { ...e0(w).pos };
    const ev = run(w, 1, USE);
    expect(ev).toEqual([{ t: 'door', x: 11, y: 2, open: true }]);
    const g = e0(w);
    expect(g.state).toBe('investigate');
    expect(g.investigate).toEqual(WEST_FRONT);
    expect(g.angle).toBeCloseTo(angleTo(g.pos, WEST_FRONT), 12);
    // The player slips away out of sight.
    w.player.pos = { ...POCKET };

    let n = 0;
    while (e0(w).investigate && n < ticks(15)) {
      run(w, 1);
      n++;
    }
    expect(e0(w).state).toBe('investigate');
    expect(e0(w).investigate).toBeUndefined();
    expect(dist(e0(w).pos, WEST_FRONT)).toBeLessThan(1e-6);

    const look = ticksIn(w, 'investigate');
    expect(Math.abs(look - ticks(SEARCH_TIME))).toBeLessThanOrEqual(2);
    expect(e0(w).state).toBe('return');
    ticksIn(w, 'return');
    expect(e0(w).state).toBe('stand');
    expect(dist(e0(w).pos, home)).toBeLessThan(1e-6);
    expect(e0(w).angle).toBe(0);
  });

  it('a guard with his back to the door hears it within DOOR_NOISE_DIST flood steps, not beyond', () => {
    for (const [x, heard] of [
      [6.5, true], // 5 steps
      [5.5, true], // 6 steps
      [4.5, false], // 7 steps
    ] as const) {
      const w = mk(DOORWAY, [guard(x, 2.5, 'W')]);
      const angle = e0(w).angle;
      run(w, 1, USE);
      if (heard) {
        expect(e0(w).state).toBe('investigate');
        expect(e0(w).investigate).toEqual(WEST_FRONT);
        expect(e0(w).angle).toBeCloseTo(0, 12);
      } else {
        expectUntouched(e0(w), angle);
      }
    }
  });

  it('the sound carries to both sides of the door: a guard on the player side checks the tile on his side', () => {
    // (13,1) faces east, away from door and player: 3 flood steps from the door on its east side.
    const w = mk(DOORWAY, [guard(13.5, 1.5, 'E')]);
    run(w, 1, USE);
    expect(e0(w).state).toBe('investigate');
    expect(e0(w).investigate).toEqual(EAST_FRONT);
    expect(e0(w).angle).toBeCloseTo(angleTo({ x: 13.5, y: 1.5 }, EAST_FRONT), 12);
  });

  it('a N-S door: the target is the neighbour north or south on the guard side; level with the door, the north one', () => {
    // (1,2) is level with the door (y difference exactly 0) and 4 flood steps away; (5,3) is south of it, 3 steps.
    const w = mk(NS, [guard(1.5, 2.5, 'E'), guard(5.5, 3.5, 'E')], { x: 3, y: 3, facing: 'N' });
    expect(w.enemies[0]!.partner).toBeUndefined();
    run(w, 1, USE);
    expect(w.enemies[0]!.state).toBe('investigate');
    expect(w.enemies[0]!.investigate).toEqual({ x: 3.5, y: 1.5 });
    expect(w.enemies[1]!.state).toBe('investigate');
    expect(w.enemies[1]!.investigate).toEqual({ x: 3.5, y: 3.5 });
  });

  it('noticing draws no rng value and emits no event', () => {
    const w = mk(DOORWAY, [guard(6.5, 2.5, 'W'), guard(1.5, 2.5, 'E')]);
    const rng = w.rng.getState();
    noticeDoor(w, w.doors[0]!);
    expect(w.enemies[0]!.state).toBe('investigate');
    expect(w.enemies[1]!.state).toBe('investigate');
    expect(w.rng.getState()).toBe(rng);
    expect(w.events).toEqual([]);
  });

  it('a door an enemy opens on its path is noticed by no one', () => {
    // The patrol walks east through the door; the guard at (5,3) watches the door.
    const w = mk(DOORWAY, [guard(8.5, 2.5, 'E', [{ x: 8.5, y: 2.5 }, { x: 13.5, y: 2.5 }]), guard(5.5, 3.5, 'E')], {
      x: 1,
      y: 5,
    });
    const watcher = w.enemies[1]!;
    expect(watcher.partner).toBeUndefined();
    let n = 0;
    while (w.doors[0]!.state === 'closed' && n < ticks(10)) {
      run(w, 1);
      n++;
    }
    expect(w.doors[0]!.state).not.toBe('closed');
    run(w, 5);
    expect(w.enemies[0]!.state).toBe('patrol');
    expect(watcher.state).toBe('stand');
    expect(watcher.angle).toBe(0);
    expect(watcher.investigate).toBeUndefined();
  });

  it('reopening a closing door or using an open or opening one is not noticed (a closed one is)', () => {
    for (const [state, open, heard] of [
      ['closing', 0.5, false],
      ['open', 1, false],
      ['opening', 0.3, false],
      ['closed', 0, true],
    ] as const) {
      const w = mk(DOORWAY, [guard(8.5, 2.5, 'W')]);
      const d = w.doors[0]!;
      d.state = state;
      d.open = open;
      d.timer = 2;
      const angle = e0(w).angle;
      run(w, 1, USE);
      if (heard) expect(e0(w).state).toBe('investigate');
      else expectUntouched(e0(w), angle);
    }
  });

  it('a locked door the player cannot open is not noticed', () => {
    const w = mk(LOCKED, [guard(8.5, 2.5, 'W')]);
    const angle = e0(w).angle;
    const ev = run(w, 1, USE);
    expect(ev).toEqual([{ t: 'locked', key: 'brass' }]);
    expectUntouched(e0(w), angle);
  });

  it('an enemy already investigating elsewhere is sent to the door; one in a fight is not', () => {
    const w = mk(DOORWAY, [guard(6.5, 2.5, 'W')]);
    startInvestigating(w, e0(w), { x: 2.5, y: 1.5 });
    run(w, 1, USE);
    expect(e0(w).state).toBe('investigate');
    expect(e0(w).investigate).toEqual(WEST_FRONT);
    // It walked one tick towards its old spot before the use (tryUse runs after the AI); it now faces the new one.
    expect(e0(w).angle).toBeCloseTo(angleTo(e0(w).pos, WEST_FRONT), 12);

    const s = mk(DOORWAY, [guard(6.5, 2.5, 'W')]);
    setState(e0(s), 'search');
    run(s, 1, USE);
    expect(e0(s).state).toBe('search');
    expect(e0(s).investigate).toBeUndefined();
  });

  it('a pair that both notice: the nearer one checks, the other only turns to the door', () => {
    // Both see the door; their target is (10,2): 3 tiles from (7,2), sqrt(17) from (6,1).
    const w = mk(DOORWAY, [guard(6.5, 1.5, 'E'), guard(7.5, 2.5, 'E')]);
    const [far, near] = [w.enemies[0]!, w.enemies[1]!];
    expect(far.partner).toBe(near.id);
    run(w, 1, USE);
    expect(near.state).toBe('investigate');
    expect(near.investigate).toEqual(WEST_FRONT);
    expect(far.state).toBe('stand');
    expect(far.angle).toBeCloseTo(angleTo({ x: 6.5, y: 1.5 }, DOOR_CENTRE), 12);
    expect(far.angle).not.toBe(0);
    expect(far.investigate).toBeUndefined();
    expect(far.path).toEqual([]);
  });

  it('a pair at the same distance from their target: the lower id checks', () => {
    // (8,1) and (8,3) are both sqrt(5) from (10.5,2.5).
    const w = mk(DOORWAY, [guard(8.5, 1.5, 'E'), guard(8.5, 3.5, 'E')]);
    const [a, b] = [w.enemies[0]!, w.enemies[1]!];
    expect(a.partner).toBe(b.id);
    run(w, 1, USE);
    expect(a.state).toBe('investigate');
    expect(a.investigate).toEqual(WEST_FRONT);
    expect(b.state).toBe('stand');
    expect(b.angle).toBeCloseTo(angleTo({ x: 8.5, y: 3.5 }, DOOR_CENTRE), 12);
  });

  it('a pair where only one notices: it checks, the partner is untouched', () => {
    // (5,2) faces the door 6 tiles off; its partner (3,2) has its back to it, 8 flood steps away.
    const w = mk(DOORWAY, [guard(5.5, 2.5, 'E'), guard(3.5, 2.5, 'W')]);
    const [a, b] = [w.enemies[0]!, w.enemies[1]!];
    expect(a.partner).toBe(b.id);
    const angle = b.angle;
    run(w, 1, USE);
    expect(a.state).toBe('investigate');
    expect(a.investigate).toEqual(WEST_FRONT);
    expectUntouched(b, angle);
  });

  it('an enemy on duty in the door tile itself keeps its state and facing (it has no side to go to)', () => {
    // Unreachable in play (a door never closes on an occupied tile): the guard is put into the closed door tile (11,2).
    // It faces north, so the player east of it is outside its cone.
    const w = mk(DOORWAY, [guard(8.5, 2.5, 'N')]);
    const g = e0(w);
    g.pos = { ...DOOR_CENTRE };
    expect(w.doors[0]!.state).toBe('closed');
    const angle = g.angle;
    run(w, 1, USE);
    expectUntouched(g, angle);
  });

  it('an inactive boss and a boss dog do not notice the door', () => {
    // The boss at (9,4) faces the door (4,4) 5 tiles west; the dog (6,2) is 4 flood steps from it. The player opens
    // it from the west room.
    const level = parseLevel({
      id: 't',
      name: 'T',
      grid: BOSS_GRID,
      objects: [
        { type: 'boss', id: 'ratzenhuber', x: 9.5, y: 4.5, facing: 'W', arena: { x0: 5, y0: 1, x1: 9, y1: 7 } },
        { type: 'enemy', kind: 'dog', x: 6.5, y: 2.5, facing: 'N' },
      ],
      player: { x: 3, y: 4, facing: 'E' },
    });
    const w = createWorld(level, 4, DEFAULT_LOADOUT);
    w.player.god = true;
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    const dog = w.enemies.find((e) => e.kind === 'dog')!;
    dog.owner = boss.id;
    const bossAngle = boss.angle;
    const dogAngle = dog.angle;
    const ev = run(w, 1, USE);
    expect(ev).toEqual([{ t: 'door', x: 4, y: 4, open: true }]);
    expect(boss.boss!.active).toBe(false);
    expect(boss.state).toBe('stand');
    expect(boss.angle).toBe(bossAngle);
    expect(boss.investigate).toBeUndefined();
    expect(dog.state).toBe('stand');
    expect(dog.angle).toBe(dogAngle);
    expect(dog.investigate).toBeUndefined();

    // Without its owner the same dog notices it and checks the tile on its side (east).
    delete dog.owner;
    const d = w.doors[0]!;
    d.state = 'closed';
    d.open = 0;
    run(w, 1, USE);
    expect(dog.state).toBe('investigate');
    expect(dog.investigate).toEqual({ x: 5.5, y: 4.5 });
    expect(boss.state).toBe('stand');
    expect(boss.boss!.active).toBe(false);
  });

  it('a guard round a corner checks the side it can reach without the door, even if its position projects across', () => {
    // Door (5,3) between walls N and S: the passage runs E-W. The west room is x 1..4; the guard's corridor runs along
    // row 1 (x 2..6) and down column 6 to the door's east neighbour (6,3). From (3,1) the guard projects onto the west
    // side (offset -2), from (5,1) it is level with the door (offset 0, the old tie to W); either way only the east
    // neighbour is reachable without the door tile. Both face east, so they only hear it (6 and 4 flood steps).
    const CORNER = ['########', '##.....#', '######.#', '#....D.#', '#....#.#', '#....#.#', '########'];
    const doorTile = { x: 5, y: 3 };
    for (const x of [3.5, 5.5]) {
      const w = mk(CORNER, [guard(x, 1.5, 'E')], { x: 4, y: 3, facing: 'E' });
      const ev = run(w, 1, USE);
      expect(ev).toEqual([{ t: 'door', x: 5, y: 3, open: true }]);
      const g = e0(w);
      expect(g.state).toBe('investigate');
      expect(g.investigate).toEqual({ x: 6.5, y: 3.5 });

      // It walks to the east neighbour and never sets foot in the door tile.
      let n = 0;
      while (e0(w).investigate && n < ticks(15)) {
        run(w, 1);
        n++;
        expect(Math.floor(e0(w).pos.x) === doorTile.x && Math.floor(e0(w).pos.y) === doorTile.y).toBe(false);
      }
      expect(e0(w).investigate).toBeUndefined();
      expect(dist(e0(w).pos, { x: 6.5, y: 3.5 })).toBeLessThan(1e-6);
    }
  });

  it('a guard that hears the door but must walk round solid decor still checks the side it can reach', () => {
    // Door (5,5) between walls N and S: the passage runs E-W. The guard at (3,3) faces east and cannot see the door; it
    // hears it at 6 sound steps (sound ignores decor). Two solid barrels at (4,3) and (4,2) make its walk to the east
    // neighbour (6,5) 9 steps, past DOOR_NOISE_DIST + 1; the west neighbour (4,5) is reachable only through the door.
    // Its position projects onto the west side (offset -2), the player's side.
    const GRID = ['#########', '#.......#', '#.......#', '#.......#', '######.##', '#....D.##', '#....####', '#########'];
    const barrel = (x: number, y: number): LevelObject => ({ type: 'decor', sprite: 'barrel', x, y, solid: true });
    const doorTile = { x: 5, y: 5 };
    const eastFront = { x: 6.5, y: 5.5 };
    const w = mk(GRID, [guard(3.5, 3.5, 'E'), barrel(4.5, 3.5), barrel(4.5, 2.5)], { x: 4, y: 5, facing: 'E' });
    const ev = run(w, 1, USE);
    expect(ev).toEqual([{ t: 'door', x: 5, y: 5, open: true }]);
    const g = e0(w);
    expect(g.state).toBe('investigate');
    expect(g.investigate).toEqual(eastFront);

    // The player slips into the west room's south-west corner; the guard walks round the barrels to the east neighbour
    // and never sets foot in the door tile on the way.
    w.player.pos = { x: 1.5, y: 6.5 };
    let n = 0;
    while (dist(e0(w).pos, eastFront) > 1e-6 && n < ticks(15)) {
      run(w, 1);
      n++;
      expect(e0(w).state).toBe('investigate');
      expect(Math.floor(e0(w).pos.x) === doorTile.x && Math.floor(e0(w).pos.y) === doorTile.y).toBe(false);
    }
    expect(dist(e0(w).pos, eastFront)).toBeLessThan(1e-6);
  });
});
