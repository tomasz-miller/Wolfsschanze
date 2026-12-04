import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/core/math';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { alarmRoute, reachesAlarmSwitch, triggerAlarm } from '../../src/sim/alarm';
import { damageEnemy } from '../../src/sim/ai/combat';
import { PAIN_TIME, USE_RANGE } from '../../src/sim/tuning';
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
  it('a runner reaches the switch past a guard parked on the tile in front of it', () => {
    // Guard 0 stands on the goal tile; runner 1 comes down along the wall.
    const w = mk(SWITCH_HALL, [guard(10.5, 3.5, 'N'), guard(10.5, 1.5, 'S')]);
    const runner = w.enemies[1]!;
    alertNow(w, 1);
    run(w, 1);
    expect(runner.state).toBe('runToAlarm');
    const ev: SimEvent[] = [];
    for (let i = 0; i < 600 && !w.alarm.active && runner.state === 'runToAlarm'; i++) ev.push(...run(w, 1));
    expect(w.alarm.active).toBe(true);
    expect(alarms(ev)).toHaveLength(1);
    expect(runner.state).toBe('chase');
    expect(dist(runner.pos, FACE)).toBeLessThanOrEqual(USE_RANGE);
    expect(Math.floor(runner.pos.y)).toBe(2); // it never got onto the goal tile
  });

  it('the alarm goes on the first tick the runner is within USE_RANGE of the switch face, not before', () => {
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
    expect(prev).toBeGreaterThan(USE_RANGE);
    expect(dist(e.pos, FACE)).toBeLessThanOrEqual(USE_RANGE);
    expect(e.pos.x).toBeLessThan(GOAL.x); // short of the goal tile centre
  });

  it('a runner held farther than USE_RANGE from the switch face does not trigger the alarm', () => {
    // Coming straight at the switch along row 3, the runner touches the parked guard 1.1 tiles from the face.
    const w = mk(SWITCH_HALL, [guard(10.5, 3.5, 'W'), guard(6.5, 3.5, 'E')]);
    const runner = w.enemies[1]!;
    alertNow(w, 1);
    run(w, 1);
    expect(runner.state).toBe('runToAlarm');
    let closest = Infinity;
    for (let i = 0; i < 600 && runner.state === 'runToAlarm'; i++) {
      run(w, 1);
      closest = Math.min(closest, dist(runner.pos, FACE));
    }
    expect(closest).toBeGreaterThan(USE_RANGE);
    expect(runner.state).toBe('chase'); // stuck behind the parked guard: it gives up the run
    expect(w.alarm.active).toBe(false);
  });

  it('the switch is not reached through a wall corner', () => {
    // Switch (3,2) with two fronts: (2,2) to the west and (3,3) to the south, in different rooms.
    const grid = ['######', '#..###', '#..A##', '###.##', '###..#', '######'];
    const w = mk(grid, [], { x: 1.5, y: 1.5 });
    const west = { x: 2.5, y: 2.5 };
    // Within USE_RANGE of the west face midpoint (3,2.5), but behind the corner of the wall at (2,3).
    expect(dist({ x: 3.25, y: 3.3 }, { x: 3, y: 2.5 })).toBeLessThanOrEqual(USE_RANGE);
    expect(reachesAlarmSwitch(w, { x: 3.25, y: 3.3 }, west)).toBe(false);
    expect(reachesAlarmSwitch(w, { x: 2.3, y: 2.5 }, west)).toBe(true);
    expect(reachesAlarmSwitch(w, { x: 1.9, y: 2.5 }, west)).toBe(false); // 1.1 tiles away
    expect(reachesAlarmSwitch(w, { x: 3.25, y: 3.3 }, { x: 3.5, y: 3.5 })).toBe(true); // its own front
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
