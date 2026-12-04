import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/core/math';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { triggerAlarm } from '../../src/sim/alarm';
import { damageEnemy } from '../../src/sim/ai/combat';
import { hashWorld } from '../../src/sim/hash';
import {
  ALARM_SEARCH_RADIUS,
  ALARM_SWITCH_MAX_PATH,
  BURST_SHOTS,
  BURST_WINDOW,
  SEARCH_PAUSE,
  SEARCH_TIME,
} from '../../src/sim/tuning';
import type { AiState, Command, SimEvent, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const FIRE: Command = { ...IDLE, fire: true };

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
// The same hall without a switch.
const HALL = ['############', '#..........#', '#..........#', '#..........#', '############', '#.##########', '############'];
// A corridor with a switch at its east end (32,1); the tile in front of it is (31,1).
const SWITCH_CORRIDOR = ['#################################', '#...............................A', '#################################'];
// A 28x13 room for wandering, plus a sealed pocket at (1,15).
const BIG = [
  '##############################',
  ...Array.from({ length: 13 }, () => '#............................#'),
  '##############################',
  '#.############################',
  '##############################',
];
const POCKET = { x: 1.5, y: 5.5 };
const BIG_POCKET = { x: 1.5, y: 15.5 };

function mk(grid: string[], objects: LevelObject[], player = { x: 1, y: 2 }, seed = 9): World {
  const w = createWorld(parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'E' } }), seed, DEFAULT_LOADOUT);
  w.player.god = true;
  return w;
}

const enemy = (x: number, y: number, facing: 'N' | 'E' | 'S' | 'W' = 'W', kind: 'guard' | 'soldier' | 'dog' = 'guard'): LevelObject => ({
  type: 'enemy',
  kind,
  x,
  y,
  facing,
});

function run(w: World, n: number, cmd: Command = IDLE): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

/** Fires `n` pistol shots `every` ticks apart (a press, then released until the next one). */
function clicks(w: World, n: number, every: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    out.push(...run(w, 1, FIRE));
    out.push(...run(w, every - 1));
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

describe('alarm runner', () => {
  it('runner reaching switch triggers alarm', () => {
    expect(ALARM_SWITCH_MAX_PATH).toBe(12);
    const w = mk(SWITCH_HALL, [enemy(8.5, 1.5)]);
    const e = w.enemies[0]!;
    const ev: SimEvent[] = [];
    let ran = false;
    for (let i = 0; i < 600 && !w.alarm.active; i++) {
      const step = run(w, 1);
      ev.push(...step);
      if (e.state === 'runToAlarm') {
        ran = true;
        // A runner never attacks.
        expect(step.some((x) => x.t === 'shot')).toBe(false);
      }
    }
    expect(ran).toBe(true);
    expect(w.alarm.active).toBe(true);
    expect(w.alarm.tick).toBe(w.tick - 1);
    expect(alarms(ev)).toHaveLength(1);
    // It arrived at the tile in front of the switch and then chases.
    expect(Math.floor(e.pos.x)).toBe(10);
    expect(Math.floor(e.pos.y)).toBe(3);
    expect(e.state).toBe('chase');
  });

  it('killing runner prevents alarm', () => {
    const w = mk(SWITCH_HALL, [enemy(8.5, 1.5)]);
    const e = w.enemies[0]!;
    for (let i = 0; i < 120 && e.state !== 'runToAlarm'; i++) run(w, 1);
    expect(e.state).toBe('runToAlarm');
    damageEnemy(w, 0, 1000);
    expect(e.state).toBe('dead');
    const ev = run(w, 600);
    expect(alarms(ev)).toEqual([]);
    expect(w.alarm.active).toBe(false);
  });

  it('only one runner at a time: the shortest path wins, ties go to the lower id', () => {
    // Guards 0 and 1 are both one tile from the tile in front of the switch, guard 2 farther away.
    const w = mk(SWITCH_HALL, [enemy(5.5, 1.5), enemy(10.5, 2.5), enemy(9.5, 3.5)], POCKET);
    alertNow(w, 0);
    alertNow(w, 1);
    alertNow(w, 2);
    run(w, 1);
    expect(w.enemies.map((e) => e.state)).toEqual(['chase', 'runToAlarm', 'chase']);
    // A later alert does not start a second runner.
    const w2 = mk(SWITCH_HALL, [enemy(9.5, 1.5), enemy(5.5, 3.5)], POCKET);
    alertNow(w2, 1);
    run(w2, 1);
    expect(w2.enemies[1]!.state).toBe('runToAlarm');
    alertNow(w2, 0);
    run(w2, 1);
    expect(w2.enemies[0]!.state).toBe('chase');
  });

  it('only guards and soldiers run, and only to a switch within ALARM_SWITCH_MAX_PATH', () => {
    const dog = mk(SWITCH_HALL, [enemy(9.5, 2.5, 'W', 'dog')], POCKET);
    alertNow(dog, 0);
    run(dog, 1);
    expect(dog.enemies[0]!.state).toBe('chase');

    const soldier = mk(SWITCH_HALL, [enemy(9.5, 2.5, 'W', 'soldier')], POCKET);
    alertNow(soldier, 0);
    run(soldier, 1);
    expect(soldier.enemies[0]!.state).toBe('runToAlarm');

    // From x = 19 the tile in front of the switch is 12 tiles away; from x = 18 it is 13.
    const near = mk(SWITCH_CORRIDOR, [enemy(19.5, 1.5)], { x: 1, y: 1 });
    alertNow(near, 0);
    run(near, 1);
    expect(near.enemies[0]!.state).toBe('runToAlarm');
    const far = mk(SWITCH_CORRIDOR, [enemy(18.5, 1.5)], { x: 1, y: 1 });
    alertNow(far, 0);
    run(far, 1);
    expect(far.enemies[0]!.state).toBe('chase');
  });

  it('no runner once the alarm is on', () => {
    const w = mk(SWITCH_HALL, [enemy(9.5, 2.5)], POCKET);
    triggerAlarm(w);
    alertNow(w, 0);
    run(w, 1);
    expect(w.enemies[0]!.state).toBe('chase');
  });

  it('a runner whose path becomes impossible gives up and chases', () => {
    const w = mk(SWITCH_HALL, [enemy(5.5, 1.5)], POCKET);
    alertNow(w, 0);
    run(w, 1);
    const e = w.enemies[0]!;
    expect(e.state).toBe('runToAlarm');
    w.grid.setTile(10, 3, 'wall'); // the tile in front of the switch is walled up
    w.grid.setTile(10, 2, 'wall');
    w.grid.setTile(9, 3, 'wall');
    for (let i = 0; i < 600 && e.state === 'runToAlarm'; i++) run(w, 1);
    expect(e.state).not.toBe('runToAlarm');
    expect(w.alarm.active).toBe(false);
  });
});

describe('alarm runner blocked by the player', () => {
  it('a runner the player blocks bodily gives up and chases', () => {
    const w = mk(SWITCH_CORRIDOR, [enemy(19.5, 1.5, 'E')], { x: 25, y: 1 });
    const e = w.enemies[0]!;
    alertNow(w, 0);
    run(w, 1);
    expect(e.state).toBe('runToAlarm');
    for (let i = 0; i < 600 && e.state === 'runToAlarm'; i++) run(w, 1);
    expect(e.state).not.toBe('runToAlarm');
    expect(w.alarm.active).toBe(false);
    expect(e.pos.x).toBeLessThan(25.5);
  });
});

describe('burst alarm', () => {
  it('burst of six shots triggers alarm', () => {
    expect(BURST_SHOTS).toBe(6);
    expect(BURST_WINDOW).toBe(3);
    const w = mk(HALL, [enemy(9.5, 1.5, 'E')]);
    w.player.angle = Math.PI / 2; // into the south wall
    const five = clicks(w, 5, 20);
    expect(alarms(five)).toEqual([]);
    expect(w.alarm.active).toBe(false);
    const sixth = run(w, 1, FIRE);
    expect(alarms(sixth)).toEqual([{ t: 'alarm' }]);
    expect(w.alarm.active).toBe(true);
  });

  it('six shots spread over more than BURST_WINDOW do not trigger it', () => {
    const w = mk(HALL, [enemy(9.5, 1.5, 'E')]);
    w.player.angle = Math.PI / 2;
    expect(alarms(clicks(w, 8, 40))).toEqual([]);
    expect(w.alarm.active).toBe(false);
  });

  it('a burst nobody hears does not trigger it', () => {
    // The only enemy is behind a closed door.
    const rooms = ['#############', '#.....#.....#', '#.....D.....#', '#.....#.....#', '#############'];
    const w = mk(rooms, [enemy(10.5, 2.5, 'E')]);
    w.player.angle = Math.PI / 2;
    expect(alarms(clicks(w, 8, 16))).toEqual([]);
    expect(w.alarm.active).toBe(false);
  });

  it('alarm triggers only once', () => {
    const w = mk(HALL, [enemy(9.5, 1.5, 'E')]);
    w.player.angle = Math.PI / 2;
    const ev = clicks(w, 14, 16);
    expect(alarms(ev)).toHaveLength(1);
    const tick = w.alarm.tick;
    triggerAlarm(w);
    expect(takeEvents(w).filter((e) => e.t === 'alarm')).toEqual([]);
    expect(w.alarm.tick).toBe(tick);
  });
});

describe('triggerAlarm', () => {
  it('alarm switches enemies to search', () => {
    const states: AiState[] = ['stand', 'patrol', 'alerted', 'runToAlarm', 'search'];
    const w = mk(
      BIG,
      states.map((_, i) => enemy(3.5 + 5 * i, 3.5, 'N')),
      BIG_POCKET,
    );
    w.enemies.forEach((e, i) => {
      e.state = states[i]!;
      e.stateTime = 1;
    });
    w.enemies[1]!.patrol = [
      { x: 8.5, y: 5.5 },
      { x: 8.5, y: 8.5 },
    ];
    w.tick = 42;
    triggerAlarm(w);
    expect(w.alarm).toEqual({ active: true, tick: 42 });
    expect(takeEvents(w)).toEqual([{ t: 'alarm' }]);
    expect(w.enemies.map((e) => e.state)).toEqual(['search', 'search', 'search', 'search', 'search']);
    expect(w.enemies[1]!.patrol).toEqual([]); // the patrol is over
  });

  it('enemies in chase, attack, pain or dead keep their state on alarm', () => {
    const states: AiState[] = ['chase', 'attack', 'pain', 'dead'];
    const w = mk(
      BIG,
      states.map((_, i) => enemy(3.5 + 5 * i, 3.5, 'N')),
      BIG_POCKET,
    );
    w.enemies.forEach((e, i) => {
      e.state = states[i]!;
      e.stateTime = 0.1;
    });
    triggerAlarm(w);
    expect(w.enemies.map((e) => e.state)).toEqual(states);
    expect(w.enemies.map((e) => e.stateTime)).toEqual([0.1, 0.1, 0.1, 0.1]);
  });

  it('a new world starts with the alarm off and no shot record', () => {
    const w = mk(SWITCH_HALL, [enemy(8.5, 1.5)]);
    expect(w.alarm).toEqual({ active: false, tick: 0 });
    expect(w.playerShots).toEqual([]);
  });
});

describe('search', () => {
  it('during the alarm, search wanders within ALARM_SEARCH_RADIUS, keeps moving for 20 s and never stands', () => {
    expect(ALARM_SEARCH_RADIUS).toBe(8);
    expect(SEARCH_PAUSE).toEqual([0.5, 1.5]);
    const w = mk(BIG, [enemy(15.5, 7.5, 'N')], BIG_POCKET);
    const e = w.enemies[0]!;
    triggerAlarm(w);
    const start = { ...e.pos };
    const tiles = new Set<string>();
    let maxD = 0;
    let walkStart = e.walk;
    for (let t = 1; t <= 20 * 60; t++) {
      run(w, 1);
      expect(e.state).toBe('search');
      maxD = Math.max(maxD, dist(e.pos, start));
      tiles.add(`${Math.floor(e.pos.x)},${Math.floor(e.pos.y)}`);
      if (t % 240 === 0) {
        // Walked at least a tile in every 4 s window.
        expect(e.walk - walkStart).toBeGreaterThan(1);
        walkStart = e.walk;
      }
    }
    expect(maxD).toBeLessThanOrEqual(ALARM_SEARCH_RADIUS + 1e-9);
    expect(maxD).toBeGreaterThan(2);
    expect(tiles.size).toBeGreaterThanOrEqual(8);
  });

  it('during the alarm, search first goes to lastSeen and wanders around it', () => {
    const w = mk(BIG, [enemy(4.5, 7.5, 'N')], BIG_POCKET);
    const e = w.enemies[0]!;
    e.lastSeen = { x: 22.5, y: 7.5 };
    triggerAlarm(w);
    let reached = -1;
    for (let t = 0; t < 30 * 60; t++) {
      run(w, 1);
      expect(e.state).toBe('search');
      if (reached < 0 && dist(e.pos, { x: 22.5, y: 7.5 }) < 1e-6) reached = t;
      if (reached >= 0) expect(dist(e.pos, { x: 22.5, y: 7.5 })).toBeLessThanOrEqual(ALARM_SEARCH_RADIUS + 1e-9);
    }
    expect(reached).toBeGreaterThan(0);
    expect(reached).toBeLessThan(15 * 60);
  });

  it('search without the alarm ends in stand', () => {
    const w = mk(BIG, [enemy(15.5, 7.5, 'N')], BIG_POCKET);
    const e = w.enemies[0]!;
    e.state = 'search';
    e.stateTime = 0;
    let ticks = 0;
    while (e.state === 'search' && ticks < 600) {
      run(w, 1);
      ticks++;
    }
    expect(e.state).toBe('stand');
    expect(ticks / 60).toBeGreaterThanOrEqual(SEARCH_TIME);
    expect(ticks / 60).toBeLessThanOrEqual(SEARCH_TIME + 3 / 60);
  });
});

describe('determinism with noise, a runner and the alarm', () => {
  function play(seed: number): { w: World; ran: boolean; ev: SimEvent[] } {
    const w = mk(SWITCH_HALL, [enemy(8.5, 1.5, 'E'), enemy(5.5, 3.5, 'E')], { x: 1, y: 2 }, seed);
    w.player.angle = Math.PI / 2;
    let ran = false;
    const ev: SimEvent[] = [];
    for (let i = 0; i < 12 * 60; i++) {
      const cmd: Command = i % 40 === 0 ? { ...FIRE, turn: 0.002 } : { ...IDLE, strafe: i % 120 < 60 ? 1 : -1 };
      ev.push(...run(w, 1, cmd));
      if (w.enemies.some((e) => e.state === 'runToAlarm')) ran = true;
    }
    return { w, ran, ev };
  }

  it('same seed gives the same hash', () => {
    const a = play(21);
    const b = play(21);
    expect(a.ran).toBe(true);
    expect(a.w.alarm.active).toBe(true);
    expect(alarms(a.ev)).toHaveLength(1);
    expect(hashWorld(a.w)).toBe(hashWorld(b.w));
  });
});
