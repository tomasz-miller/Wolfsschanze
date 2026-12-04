import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/core/math';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { alarmRoute, reachesAlarmSwitch, triggerAlarm } from '../../src/sim/alarm';
import { damageEnemy } from '../../src/sim/ai/combat';
import { ENEMY_SWITCH_REACH, PAIN_TIME, USE_RANGE } from '../../src/sim/tuning';
import type { SimEvent, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

// A hall with an alarm switch in its east wall at (11,3); the tile in front of it is (10,3). Sealed pocket at (1,5).
const SWITCH_HALL = [
  '############',
  '#..........#',
  '#..........#',
  '#..........A',
  '############',
  '#.##########',
  '############',
];
const POCKET = { x: 1.5, y: 5.5 };
/** Midpoint of the face between the switch (11,3) and the tile in front of it (10,3). */
const FACE = { x: 11, y: 3.5 };
const GOAL = { x: 10.5, y: 3.5 };

function mk(grid: string[], objects: LevelObject[], player: Vec2 = POCKET, seed = 9): World {
  const w = createWorld(parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'E' } }), seed, DEFAULT_LOADOUT);
  w.player.god = true;
  return w;
}

const guard = (x: number, y: number, facing: 'N' | 'E' | 'S' | 'W' = 'W'): LevelObject => ({ type: 'enemy', kind: 'guard', x, y, facing });

function run(w: World, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, IDLE);
    out.push(...takeEvents(w));
  }
  return out;
}

const alarms = (ev: SimEvent[]) => ev.filter((e) => e.t === 'alarm');
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

/** Puts enemy `i` in `alerted` with a reaction that ends on the next tick. */
function alertNow(w: World, i: number): void {
  const e = w.enemies[i]!;
  e.state = 'alerted';
  e.stateTime = 1;
  e.reaction = 0.5;
  e.lastSeen = { ...w.player.pos };
}

/** Damages enemy `id` with the pain roll forced: `roll` 0 always gives pain, 0.999 never does. */
function hit(w: World, id: number, dmg: number, roll: number): void {
  const next = w.rng.next;
  w.rng.next = () => roll;
  try {
    damageEnemy(w, id, dmg);
  } finally {
    w.rng.next = next;
  }
}

describe('runner tie-break (M1)', () => {
  it('geometrically equal routes whose step sums differ in float order go to the lower id', () => {
    // Guard 0 runs to the alcove switch (3,5) along diagonal, diagonal, orthogonal steps; guard 1 runs to the east
    // switch (16,3) along diagonal, orthogonal, diagonal steps. Both routes are 1 + 2·√2 tiles long.
    const grid = [
      '#################',
      '#.....#.........#',
      '#.....#.........#',
      '#.....#.........A',
      '###.#############',
      '###A#############',
      '#.###############',
      '#################',
    ];
    const w = mk(grid, [guard(1.5, 1.5), guard(12.5, 1.5)], { x: 1.5, y: 6.5 });
    const [a, b] = w.enemies.map((e) => alarmRoute(w, e)!);
    // The precondition this test is about: equal lengths that compare unequal in floating point.
    expect(a!.length).toBeCloseTo(1 + 2 * Math.SQRT2, 12);
    expect(b!.length).toBeCloseTo(1 + 2 * Math.SQRT2, 12);
    expect(a!.length).toBeGreaterThan(b!.length);
    alertNow(w, 0);
    alertNow(w, 1);
    run(w, 1);
    expect(w.enemies.map((e) => e.state)).toEqual(['runToAlarm', 'chase']);
  });
});

describe('runner reach (M2)', () => {
  /** Runs `runner` from alerted until the alarm goes on or it leaves runToAlarm; returns its closest face distance. */
  function runFor(w: World, runner: number): { closest: number; ev: SimEvent[] } {
    const e = w.enemies[runner]!;
    alertNow(w, runner);
    run(w, 1);
    expect(e.state).toBe('runToAlarm');
    const ev: SimEvent[] = [];
    let closest = dist(e.pos, FACE);
    for (let i = 0; i < 600 && !w.alarm.active && e.state === 'runToAlarm'; i++) {
      ev.push(...run(w, 1));
      closest = Math.min(closest, dist(e.pos, FACE));
    }
    return { closest, ev };
  }

  it('a runner reaches the switch past a guard parked on the tile in front of it', () => {
    expect(ENEMY_SWITCH_REACH).toBe(1.2);
    // Guard 0 stands on the goal tile; runner 1 comes down along the wall.
    const w = mk(SWITCH_HALL, [guard(10.5, 3.5, 'N'), guard(10.5, 1.5, 'S')]);
    const runner = w.enemies[1]!;
    const { ev } = runFor(w, 1);
    expect(w.alarm.active).toBe(true);
    expect(alarms(ev)).toHaveLength(1);
    expect(runner.state).toBe('chase');
    expect(dist(runner.pos, FACE)).toBeLessThanOrEqual(ENEMY_SWITCH_REACH);
    expect(Math.floor(runner.pos.y)).toBe(2); // it never got onto the goal tile
  });

  it('head-on, a runner held 1.1 tiles off by a guard parked on the goal tile still reaches the switch', () => {
    const w = mk(SWITCH_HALL, [guard(10.5, 3.5, 'W'), guard(6.5, 3.5, 'E')]);
    const runner = w.enemies[1]!;
    const { ev } = runFor(w, 1);
    expect(alarms(ev)).toHaveLength(1);
    expect(runner.state).toBe('chase');
    const d = dist(runner.pos, FACE);
    expect(d).toBeLessThanOrEqual(ENEMY_SWITCH_REACH);
    expect(d).toBeGreaterThan(USE_RANGE); // only the longer reach gets it there: contact is at 1.1
  });

  it('on the diagonal, a runner held about 1.02 tiles off by a parked guard still reaches the switch', () => {
    const w = mk(SWITCH_HALL, [guard(10.5, 3.5, 'W'), guard(8.5, 1.5, 'E')]);
    const runner = w.enemies[1]!;
    const { ev } = runFor(w, 1);
    expect(alarms(ev)).toHaveLength(1);
    expect(runner.state).toBe('chase');
    expect(dist(runner.pos, FACE)).toBeLessThanOrEqual(ENEMY_SWITCH_REACH);
    expect(dist(runner.pos, w.enemies[0]!.pos)).toBeGreaterThanOrEqual(0.6 - 1e-9);
  });

  it('with a free goal tile the reach is USE_RANGE: the alarm goes on the first tick within it, not before', () => {
    expect(USE_RANGE).toBe(1);
    const w = mk(SWITCH_HALL, [guard(4.5, 3.5, 'E')]);
    const e = w.enemies[0]!;
    alertNow(w, 0);
    run(w, 1);
    expect(e.state).toBe('runToAlarm');
    let prev = dist(e.pos, FACE);
    for (let i = 0; i < 600 && !w.alarm.active; i++) {
      prev = dist(e.pos, FACE);
      run(w, 1);
      if (!w.alarm.active) expect(dist(e.pos, FACE)).toBeGreaterThan(USE_RANGE);
    }
    expect(w.alarm.active).toBe(true);
    expect(prev).toBeGreaterThan(USE_RANGE); // it passed 1.2 tiles without triggering
    expect(dist(e.pos, FACE)).toBeLessThanOrEqual(USE_RANGE);
    expect(e.pos.x).toBeLessThan(GOAL.x); // short of the goal tile centre
  });

  it('a runner held farther than ENEMY_SWITCH_REACH from the switch face does not trigger the alarm', () => {
    // A dead-end corridor: switch (8,1), goal tile (7,1). Guards parked on (7,1) and (6,1) hold the runner 2.1 tiles off.
    const grid = ['#########', '#.......A', '#########', '#.#######', '#########'];
    const w = createWorld(
      parseLevel({
        id: 't',
        name: 'T',
        grid,
        objects: [guard(7.5, 1.5, 'W'), guard(6.5, 1.5, 'W'), guard(2.5, 1.5, 'E')],
        player: { x: 1.5, y: 3.5, facing: 'E' },
      }),
      9,
      DEFAULT_LOADOUT,
    );
    w.player.god = true;
    const runner = w.enemies[2]!;
    alertNow(w, 2);
    run(w, 1);
    expect(runner.state).toBe('runToAlarm');
    let closest = Infinity;
    for (let i = 0; i < 600 && runner.state === 'runToAlarm'; i++) {
      run(w, 1);
      closest = Math.min(closest, dist(runner.pos, { x: 8, y: 1.5 }));
    }
    expect(closest).toBeGreaterThan(ENEMY_SWITCH_REACH);
    expect(runner.state).toBe('chase'); // stuck behind the parked guards: it gives up the run
    expect(w.alarm.active).toBe(false);
  });

  it('reachesAlarmSwitch: USE_RANGE on a free goal tile, ENEMY_SWITCH_REACH on an occupied one, never through a wall', () => {
    // Switch (3,2) with two fronts: (2,2) to the west and (3,3) to the south, in different rooms.
    const grid = ['######', '#..###', '#..A##', '###.##', '###..#', '######'];
    const west = { x: 2.5, y: 2.5 };
    const free = mk(grid, [], { x: 1.5, y: 1.5 });
    // Within reach of the west face midpoint (3,2.5), but behind the corner of the wall at (2,3).
    expect(dist({ x: 3.25, y: 3.3 }, { x: 3, y: 2.5 })).toBeLessThanOrEqual(USE_RANGE);
    expect(reachesAlarmSwitch(free, { x: 3.25, y: 3.3 }, west)).toBe(false);
    expect(reachesAlarmSwitch(free, { x: 3.25, y: 3.3 }, { x: 3.5, y: 3.5 })).toBe(true); // its own front
    expect(reachesAlarmSwitch(free, { x: 2.3, y: 2.5 }, west)).toBe(true);
    expect(reachesAlarmSwitch(free, { x: 1.9, y: 2.5 }, west)).toBe(false); // 1.1: free tile, USE_RANGE applies
    // A guard on the goal tile: the reach grows to ENEMY_SWITCH_REACH, and only that far.
    const taken = mk(grid, [guard(2.5, 2.5)], { x: 1.5, y: 1.5 });
    expect(reachesAlarmSwitch(taken, { x: 1.9, y: 2.5 }, west)).toBe(true);
    expect(reachesAlarmSwitch(taken, { x: 1.81, y: 2.5 }, west)).toBe(true); // 1.19
    expect(reachesAlarmSwitch(taken, { x: 1.79, y: 2.5 }, west)).toBe(false); // 1.21
    // The runner itself on the goal tile does not count; the player there does.
    expect(reachesAlarmSwitch(taken, { x: 1.9, y: 2.5 }, west, taken.enemies[0])).toBe(false);
    free.player.pos = { x: 2.5, y: 2.5 };
    expect(reachesAlarmSwitch(free, { x: 1.9, y: 2.5 }, west)).toBe(true);
  });
});

describe('runner in pain (M3)', () => {
  /** SWITCH_HALL with a runner (id 0) already on its way, `ticks` into the run. */
  function running(ticks: number, objects: LevelObject[] = []): World {
    const w = mk(SWITCH_HALL, [guard(4.5, 3.5, 'E'), ...objects]);
    alertNow(w, 0);
    run(w, 1);
    expect(w.enemies[0]!.state).toBe('runToAlarm');
    run(w, ticks);
    expect(w.enemies[0]!.state).toBe('runToAlarm');
    return w;
  }

  it('a runner put in pain keeps its goal, runs on after PAIN_TIME and triggers the alarm', () => {
    const w = running(30);
    const e = w.enemies[0]!;
    const goal = { ...e.runTo! };
    hit(w, 0, 1, 0);
    expect(e.state).toBe('pain');
    expect(e.runTo).toEqual(goal);
    const painTicks = Math.round(PAIN_TIME * 60);
    const x = e.pos.x;
    run(w, painTicks - 1);
    expect(e.state).toBe('pain');
    expect(e.pos.x).toBe(x); // no movement in pain
    run(w, 1);
    expect(e.state).toBe('runToAlarm');
    expect(e.runTo).toEqual(goal);
    const ev = run(w, 600);
    expect(alarms(ev)).toHaveLength(1);
    expect(w.alarm.active).toBe(true);
  });

  it('a hit without pain does not stop the run', () => {
    const w = running(30);
    const e = w.enemies[0]!;
    hit(w, 0, 1, 0.999);
    expect(e.state).toBe('runToAlarm');
    const ev = run(w, 600);
    expect(alarms(ev)).toHaveLength(1);
  });

  it('a runner in pain holds the runner slot', () => {
    // Guard 1 is close to the switch, but the slot is taken by the runner in pain.
    const w = running(10, [guard(9.5, 1.5, 'N')]);
    hit(w, 0, 1, 0);
    expect(w.enemies[0]!.state).toBe('pain');
    alertNow(w, 1);
    run(w, 1);
    expect(w.enemies[0]!.state).toBe('pain');
    expect(w.enemies[1]!.state).toBe('chase');
  });

  it('killing a runner in pain prevents the alarm and frees the slot', () => {
    const w = running(30, [guard(9.5, 1.5, 'N')]);
    const e = w.enemies[0]!;
    hit(w, 0, 1, 0);
    expect(e.state).toBe('pain');
    damageEnemy(w, 0, 1000);
    expect(e.state).toBe('dead');
    expect(e.runTo).toBeUndefined();
    expect(alarms(run(w, 600))).toEqual([]);
    expect(w.alarm.active).toBe(false);
    // The slot is free again: the next qualifying guard runs.
    alertNow(w, 1);
    run(w, 1);
    expect(w.enemies[1]!.state).toBe('runToAlarm');
  });

  it('a runner whose pain ends after the alarm went on chases', () => {
    const w = running(30);
    const e = w.enemies[0]!;
    hit(w, 0, 1, 0);
    triggerAlarm(w); // the burst alarm, say
    expect(e.state).toBe('pain');
    run(w, Math.round(PAIN_TIME * 60));
    expect(e.state).toBe('chase');
    expect(e.runTo).toBeUndefined();
  });
});
