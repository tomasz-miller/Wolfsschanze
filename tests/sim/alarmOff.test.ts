import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/core/math';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { triggerAlarm } from '../../src/sim/alarm';
import { startChase } from '../../src/sim/ai/state';
import { hashWorld } from '../../src/sim/hash';
import { SEARCH_TIME } from '../../src/sim/tuning';
import type { AiState, Command, SimEvent, World } from '../../src/sim/types';
import { tryUse } from '../../src/sim/use';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const FIRE: Command = { ...IDLE, fire: true };
const USE: Command = { ...IDLE, use: true };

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
// A corridor with a switch at its east end (32,1); the tile in front of it is (31,1).
const SWITCH_CORRIDOR = ['#################################', '#...............................A', '#################################'];
// A 28x13 room, and below it a sealed pocket (1,15) with an alarm switch at (2,15): the player works the switch out of
// sight and earshot of the room, and no enemy can reach it.
const ROOM = [
  '##############################',
  ...Array.from({ length: 13 }, () => '#............................#'),
  '##############################',
  '#.A###########################',
  '##############################',
];
const ROOM_SWITCH = { x: 1, y: 15 };

function mk(grid: string[], objects: LevelObject[], player = { x: 1, y: 2 }, seed = 9): World {
  const w = createWorld(parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'E' } }), seed, DEFAULT_LOADOUT);
  w.player.god = true;
  return w;
}

const enemy = (
  x: number,
  y: number,
  facing: 'N' | 'E' | 'S' | 'W' = 'W',
  patrol?: { x: number; y: number }[],
): LevelObject => ({ type: 'enemy', kind: 'guard', x, y, facing, ...(patrol ? { patrol } : {}) });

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
const offs = (ev: SimEvent[]) => ev.filter((e) => e.t === 'alarmOff');
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

describe('switching the alarm off', () => {
  it('player use turns the alarm off: one alarmOff event, alarm inactive', () => {
    const w = mk(SWITCH_HALL, [], { x: 10, y: 3 });
    triggerAlarm(w);
    takeEvents(w);
    const ev = run(w, 1, USE);
    expect(offs(ev)).toEqual([{ t: 'alarmOff' }]);
    expect(alarms(ev)).toEqual([]);
    expect(w.alarm.active).toBe(false);
    // Using it again while the alarm is off does nothing.
    const again = run(w, 5, USE);
    expect(offs(again)).toEqual([]);
    expect(alarms(again)).toEqual([]);
    expect(w.alarm.active).toBe(false);
  });

  it('use with the alarm off does nothing: the player cannot raise the alarm', () => {
    const w = mk(SWITCH_HALL, [], { x: 10, y: 3 });
    const ev = run(w, 3, USE);
    expect(ev).toEqual([]);
    expect(w.alarm.active).toBe(false);
  });

  it('use on a locked alarm does nothing', () => {
    const w = mk(SWITCH_HALL, [], { x: 10, y: 3 });
    expect(w.alarm.locked ?? false).toBe(false);
    triggerAlarm(w);
    takeEvents(w);
    w.alarm.locked = true;
    const ev = run(w, 3, USE);
    expect(offs(ev)).toEqual([]);
    expect(w.alarm.active).toBe(true);
  });

  it('the switch has the reach and targeting of a door: USE_RANGE along the view ray', () => {
    // Two tiles from the switch face: out of reach.
    const far = mk(SWITCH_HALL, [], { x: 9, y: 3 });
    triggerAlarm(far);
    expect(offs(run(far, 1, USE))).toEqual([]);
    expect(far.alarm.active).toBe(true);
    // In front of it but facing away.
    const away = mk(SWITCH_HALL, [], { x: 10, y: 3 });
    away.player.angle = Math.PI;
    triggerAlarm(away);
    expect(offs(run(away, 1, USE))).toEqual([]);
    expect(away.alarm.active).toBe(true);
  });
});

describe('re-arming after a switch-off', () => {
  it('a runner reaching a switch triggers the alarm again and updates alarm.tick', () => {
    const w = mk(SWITCH_HALL, [enemy(5.5, 1.5)], { x: 10, y: 3 });
    const all: SimEvent[] = [];
    triggerAlarm(w);
    all.push(...takeEvents(w));
    all.push(...run(w, 1, USE));
    expect(w.alarm.active).toBe(false);
    const firstTick = w.alarm.tick;
    w.player.pos = { ...POCKET };
    const e = w.enemies[0]!;
    e.state = 'alerted' as AiState;
    e.stateTime = 1;
    e.reaction = 0.5;
    e.lastSeen = { ...w.player.pos };
    let ran = false;
    for (let i = 0; i < 600 && !w.alarm.active; i++) {
      all.push(...run(w, 1));
      if (e.state === 'runToAlarm') ran = true;
    }
    expect(ran).toBe(true);
    expect(w.alarm.active).toBe(true);
    expect(alarms(all)).toHaveLength(2);
    expect(w.alarm.tick).toBe(w.tick - 1);
    expect(w.alarm.tick).toBeGreaterThan(firstTick);
  });

  it('shots fired before the switch-off do not count towards a new burst; six fresh shots trigger it', () => {
    // The guard hears the shots (16 tiles) but the switch is too far for it to run (path 16 > 12).
    const w = mk(SWITCH_CORRIDOR, [enemy(15.5, 1.5, 'W')], { x: 31, y: 1 });
    triggerAlarm(w);
    takeEvents(w);
    w.player.angle = -Math.PI / 2; // into the north wall
    expect(alarms(clicks(w, 5, 20))).toEqual([]);
    expect(w.playerShots).toHaveLength(5);
    w.player.angle = 0;
    expect(offs(run(w, 1, USE))).toHaveLength(1);
    expect(w.alarm.active).toBe(false);
    expect(w.playerShots).toEqual([]);
    w.player.angle = -Math.PI / 2;
    // With the five old shots still inside BURST_WINDOW this one would make six.
    expect(alarms(clicks(w, 5, 20))).toEqual([]);
    expect(w.alarm.active).toBe(false);
    const sixth = run(w, 1, FIRE);
    expect(alarms(sixth)).toEqual([{ t: 'alarm' }]);
    expect(w.alarm.active).toBe(true);
    expect(w.alarm.tick).toBe(w.tick - 1);
  });
});

describe('enemies on switch-off', () => {
  /** Turns the alarm on, lets it run `secs` seconds, then switches it off from the pocket; returns the off tick's events. */
  function alarmThenOff(w: World, secs: number): SimEvent[] {
    triggerAlarm(w);
    takeEvents(w);
    run(w, Math.round(secs * 60));
    const ev = run(w, 1, USE);
    expect(offs(ev)).toHaveLength(1);
    return ev;
  }

  it('a wandering searcher looks around for SEARCH_TIME, then walks home and stands facing its spawn facing', () => {
    const home = { x: 15.5, y: 7.5 };
    const w = mk(ROOM, [enemy(home.x, home.y, 'N')], ROOM_SWITCH);
    const e = w.enemies[0]!;
    alarmThenOff(w, 6);
    expect(e.state).toBe('search');
    expect(e.wander).toBeUndefined();
    expect(e.path).toEqual([]);
    const at = { ...e.pos };
    expect(dist(at, home)).toBeGreaterThan(1); // it wandered off
    // Looks around in place for SEARCH_TIME.
    let ticks = 0;
    while (e.state === 'search' && ticks < 600) {
      run(w, 1);
      ticks++;
      if (e.state === 'search') expect(e.pos).toEqual(at);
    }
    expect(ticks / 60).toBeGreaterThanOrEqual(SEARCH_TIME);
    expect(ticks / 60).toBeLessThanOrEqual(SEARCH_TIME + 3 / 60);
    expect(e.state).toBe('return');
    // Walks back home and stands there facing north.
    const walk0 = e.walk;
    for (let i = 0; i < 30 * 60 && e.state === 'return'; i++) run(w, 1);
    expect(e.state).toBe('stand');
    expect(dist(e.pos, home)).toBeLessThan(1e-6);
    expect(e.angle).toBeCloseTo(-Math.PI / 2, 9);
    expect(e.walk - walk0).toBeGreaterThan(1);
    // And stays there.
    run(w, 120);
    expect(e.state).toBe('stand');
    expect(dist(e.pos, home)).toBeLessThan(1e-6);
  });

  it('a patroller resumes its original patrol from the nearest waypoint', () => {
    const route = [
      { x: 5, y: 3 },
      { x: 12, y: 3 },
      { x: 12, y: 9 },
    ];
    const w = mk(ROOM, [enemy(5.5, 3.5, 'E', route)], ROOM_SWITCH);
    const e = w.enemies[0]!;
    const original = e.patrol.map((p) => ({ ...p }));
    alarmThenOff(w, 3);
    expect(e.state).toBe('search');
    expect(e.patrol).toEqual([]); // the alarm ended it
    // Nearest to waypoint 2 while it looks around.
    e.pos = { x: 13.5, y: 10.5 };
    let ticks = 0;
    while (e.state === 'search' && ticks < 600) {
      run(w, 1);
      ticks++;
    }
    expect(e.state).toBe('patrol');
    expect(e.patrol).toEqual(original);
    expect(e.patrolIdx).toBe(2);
    expect(e.patrolDir).toBe(1);
    // It walks the route again: every waypoint gets visited.
    const visited = new Set<number>();
    for (let i = 0; i < 30 * 60; i++) {
      run(w, 1);
      expect(e.state).toBe('patrol');
      original.forEach((p, k) => {
        if (dist(e.pos, p) < 1e-6) visited.add(k);
      });
    }
    expect([...visited].sort()).toEqual([0, 1, 2]);
  });

  it('chase, attack and pain keep their state; only searchers are sent home', () => {
    const states: AiState[] = ['chase', 'attack', 'pain', 'search', 'alerted', 'dead'];
    const w = mk(
      ROOM,
      states.map((_, i) => enemy(3.5 + 4 * i, 3.5, 'N')),
      ROOM_SWITCH,
    );
    triggerAlarm(w);
    takeEvents(w);
    w.enemies.forEach((e, i) => {
      e.state = states[i]!;
      e.stateTime = 0.1;
    });
    w.enemies[3]!.wander = { x: 15.5, y: 3.5 };
    w.enemies[3]!.pause = 0.7;
    w.enemies[3]!.path = [{ x: 16.5, y: 3.5 }];
    tryUse(w);
    expect(w.alarm.active).toBe(false);
    expect(w.enemies.map((e) => e.state)).toEqual(states);
    expect(w.enemies.map((e) => e.stateTime)).toEqual([0.1, 0.1, 0.1, 0, 0.1, 0.1]);
    expect(w.enemies.map((e) => e.returnHome)).toEqual([false, false, false, true, false, false]);
    const s = w.enemies[3]!;
    expect(s.wander).toBeUndefined();
    expect(s.pause).toBe(0);
    expect(s.path).toEqual([]);
  });

  it('a chaser that loses the player after the switch-off keeps the T11 behaviour: search, then stand in place', () => {
    const w = mk(ROOM, [enemy(20.5, 7.5, 'W')], ROOM_SWITCH);
    const e = w.enemies[0]!;
    alarmThenOff(w, 0);
    startChase(e);
    e.lastSeen = { x: 8.5, y: 7.5 };
    run(w, 1);
    expect(e.state).toBe('chase');
    for (let i = 0; i < 20 * 60 && e.state !== 'stand'; i++) run(w, 1);
    expect(e.state).toBe('stand');
    expect(Math.floor(e.pos.x)).toBe(8);
    expect(Math.floor(e.pos.y)).toBe(7);
  });

  it('an enemy that sees the player on the way home is alerted and chases', () => {
    const home = { x: 25.5, y: 7.5 };
    const w = mk(ROOM, [enemy(home.x, home.y, 'W')], ROOM_SWITCH);
    const e = w.enemies[0]!;
    alarmThenOff(w, 0);
    e.pos = { x: 5.5, y: 7.5 }; // far from home before it starts looking around
    run(w, Math.round(SEARCH_TIME * 60) + 3);
    expect(e.state).toBe('return');
    run(w, 30);
    expect(e.state).toBe('return');
    expect(e.moved).toBe(true);
    // The player steps into its path, straight ahead.
    w.player.pos = { x: e.pos.x + 5, y: e.pos.y };
    const ev = run(w, 1);
    expect(e.state).toBe('alerted');
    expect(ev).toContainEqual({ t: 'alert', enemy: 0 });
    for (let i = 0; i < 60 && e.state === 'alerted'; i++) run(w, 1);
    expect(e.state).toBe('chase');
  });

  it('an enemy that hears a shot on the way home becomes alerted', () => {
    const w = mk(ROOM, [enemy(25.5, 7.5, 'W')], ROOM_SWITCH);
    const e = w.enemies[0]!;
    alarmThenOff(w, 0);
    e.pos = { x: 5.5, y: 7.5 };
    run(w, Math.round(SEARCH_TIME * 60) + 30);
    expect(e.state).toBe('return');
    // Behind it (it walks east), firing into the west wall.
    w.player.pos = { x: 1.5, y: 7.5 };
    w.player.angle = Math.PI;
    const ev = run(w, 1, FIRE);
    expect(ev).toContainEqual({ t: 'alert', enemy: 0 });
    expect(e.state).toBe('alerted');
  });

  it('a returning enemy goes back to search when the alarm is raised again', () => {
    const w = mk(ROOM, [enemy(25.5, 7.5, 'W')], ROOM_SWITCH);
    const e = w.enemies[0]!;
    alarmThenOff(w, 0);
    e.pos = { x: 5.5, y: 7.5 };
    run(w, Math.round(SEARCH_TIME * 60) + 30);
    expect(e.state).toBe('return');
    triggerAlarm(w);
    expect(e.state).toBe('search');
    expect(e.returnHome).toBe(false);
  });
});

// A 1-wide corridor (1..30, 1) and below it a sealed pocket (1,3) with an alarm switch at (2,3).
const CORRIDOR = ['################################', '#..............................#', '################################', '#.A#############################', '################################'];

describe('two enemies walking home towards each other in a 1-wide corridor', () => {
  it('the loser stops after a bounded detour instead of being pushed back the whole way; both end standing', () => {
    const home0 = { x: 3.5, y: 1.5 };
    const home1 = { x: 28.5, y: 1.5 };
    const w = mk(CORRIDOR, [enemy(home0.x, home0.y, 'E'), enemy(home1.x, home1.y, 'W')], { x: 1, y: 3 });
    const [a, b] = [w.enemies[0]!, w.enemies[1]!];
    triggerAlarm(w);
    takeEvents(w);
    expect(offs(run(w, 1, USE))).toHaveLength(1);
    // Each starts its walk home on the far side of the other.
    a.pos = { x: 20.5, y: 1.5 };
    b.pos = { x: 11.5, y: 1.5 };
    run(w, Math.round(SEARCH_TIME * 60) + 3);
    expect([a.state, b.state]).toEqual(['return', 'return']);
    let met = Infinity;
    for (let i = 0; i < 30 * 60 && (a.state === 'return' || b.state === 'return'); i++) {
      run(w, 1);
      met = Math.min(met, Math.abs(a.pos.x - b.pos.x));
    }
    expect(met).toBeLessThan(1); // they did meet head-on
    expect([a.state, b.state]).toEqual(['stand', 'stand']);
    // Neither was pushed far back from where they met (the corridor centre, x = 16): at most two give-ways.
    expect(Math.abs(a.pos.x - 16)).toBeLessThan(3);
    expect(Math.abs(b.pos.x - 16)).toBeLessThan(3);
    expect(a.angle).toBeCloseTo(0, 9);
    expect(b.angle).toBeCloseTo(Math.PI, 9);
  });
});

describe('determinism with a switch-off', () => {
  function play(seed: number): { w: World; ev: SimEvent[]; seen: Set<AiState> } {
    // The player switches the alarm off from the sealed pocket, out of sight: a stander and a patroller wander
    // through the alarm, then look around, walk home and resume the patrol.
    const w = mk(
      ROOM,
      [
        enemy(15.5, 7.5, 'N'),
        enemy(5.5, 3.5, 'E', [
          { x: 5, y: 3 },
          { x: 12, y: 3 },
        ]),
      ],
      ROOM_SWITCH,
      seed,
    );
    triggerAlarm(w);
    const ev: SimEvent[] = takeEvents(w);
    const seen = new Set<AiState>();
    for (let i = 0; i < 26 * 60; i++) {
      ev.push(...run(w, 1, i === 6 * 60 ? USE : IDLE));
      if (i > 6 * 60) for (const e of w.enemies) seen.add(e.state);
    }
    return { w, ev, seen };
  }

  it('same seed gives the same hash, through the alarm, the switch-off, the return home and the resumed patrol', () => {
    const a = play(21);
    const b = play(21);
    expect(offs(a.ev)).toHaveLength(1);
    expect(a.seen.has('return')).toBe(true);
    expect(a.seen.has('patrol')).toBe(true);
    expect(hashWorld(a.w)).toBe(hashWorld(b.w));
    expect(a.ev).toEqual(b.ev);
    expect(hashWorld(play(22).w)).not.toBe(hashWorld(a.w));
  });
});
