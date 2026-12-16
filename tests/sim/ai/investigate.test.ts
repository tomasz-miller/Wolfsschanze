import { describe, expect, it } from 'vitest';
import { DT } from '../../../src/core/fixedStep';
import { angleTo } from '../../../src/core/math';
import type { Vec2 } from '../../../src/core/math';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { triggerAlarm } from '../../../src/sim/alarm';
import { damageEnemy } from '../../../src/sim/ai/combat';
import { setState, startInvestigating } from '../../../src/sim/ai/state';
import { hashWorld } from '../../../src/sim/hash';
import { movePlayer } from '../../../src/sim/movement';
import { hearPlayerSteps } from '../../../src/sim/noise';
import { BLOCKED_REPATH_TIME, REPATH_INTERVAL, RETURN_MAX_GIVE_WAYS, SEARCH_TIME, STEP_NOISE_DIST } from '../../../src/sim/tuning';
import type { AiState, Command, Enemy, Loadout, SimEvent, World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../../src/sim/world';

const KNIFE: Loadout = { health: 100, ammo: 16, weapons: ['knife', 'pistol'], current: 'knife' };

// An open hall, rows 1..3.
const HALL = ['############', '#..........#', '#..........#', '#..........#', '############'];
// Two rooms joined by an unlocked door at (6,2).
const ROOMS = ['#############', '#.....#.....#', '#.....D.....#', '#.....#.....#', '#############'];
// A corridor (row 1) bending south at x=1 and east again in row 4. From (1,2) the guard post (3,1) is 3 steps away but
// out of sight; (4,4) is out of sight of the whole corridor above it.
const BEND = ['########', '#......#', '#.######', '#.######', '#....###', '########'];
const HIDE = { x: 4.5, y: 4.5 };
// A hall with a sealed pocket at (1,5): sound never gets there and no path leads there.
const POCKET_HALL = ['############', '#..........#', '#..........#', '#..........#', '############', '#.##########', '############'];
const POCKET = { x: 1.5, y: 5.5 };
// Ratzenhuber's arena test grid (tests/sim/ai/ratzenhuber.test.ts) with a narrower arena: x 5..9.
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

/** The player faces `facing`; `strafe: 1` then moves him to his right. */
function mk(
  grid: string[],
  objects: LevelObject[],
  player: { x: number; y: number; facing?: 'N' | 'E' | 'S' | 'W' },
  loadout: Loadout = DEFAULT_LOADOUT,
  seed = 11,
): World {
  const { facing = 'E', ...at } = player;
  const w = createWorld(parseLevel({ id: 't', name: 'T', grid, objects, player: { ...at, facing } }), seed, loadout);
  w.player.god = true;
  return w;
}

const guard = (
  x: number,
  y: number,
  facing: 'N' | 'E' | 'S' | 'W' = 'E',
  patrol?: { x: number; y: number }[],
): LevelObject => ({ type: 'enemy', kind: 'guard', x, y, facing, ...(patrol ? { patrol } : {}) });

const WALK: Command = { ...IDLE, strafe: 1 };
const SNEAK: Command = { ...WALK, sneak: true };

function run(w: World, n: number, cmd: Command = IDLE): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

/** The hearing part of one tick: the player's move, then the footstep noise, without the AI. */
function moveAndHear(w: World, cmd: Command): void {
  movePlayer(w, cmd);
  if (w.player.moved && !cmd.sneak) hearPlayerSteps(w);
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

describe('footstep noise', () => {
  it('STEP_NOISE_DIST is 3 tiles', () => {
    expect(STEP_NOISE_DIST).toBe(3);
  });

  it('a guard hears the player walk 2 tiles behind him: investigates facing him, then sees him and is alerted', () => {
    // Guard faces east; the player stands 2 tiles west of him (behind) and strafes south.
    const w = mk(HALL, [guard(6.5, 2.5, 'E')], { x: 4, y: 2 });
    const rng = w.rng.getState();
    moveAndHear(w, WALK);
    const g = e0(w);
    expect(g.state).toBe('investigate');
    expect(g.angle).toBeCloseTo(angleTo(g.pos, w.player.pos), 12);
    expect(g.investigate).toEqual({ x: w.player.pos.x, y: w.player.pos.y });
    // Hearing draws nothing from the rng and emits nothing.
    expect(w.rng.getState()).toBe(rng);
    expect(w.events).toEqual([]);

    // In a full tick the AI runs right after the hearing: turned to the player, he sees him and is alerted.
    const w2 = mk(HALL, [guard(6.5, 2.5, 'E')], { x: 4, y: 2 });
    const ev = run(w2, 1, WALK);
    expect(e0(w2).state).toBe('alerted');
    expect(ev.filter((x) => x.t === 'alert')).toEqual([{ t: 'alert', enemy: 0 }]);
    expect(e0(w2).investigate).toBeUndefined();
  });

  it('sneaking 2 tiles behind him is silent: he keeps standing and facing away, and the knife kills him in one blow', () => {
    const w = mk(HALL, [guard(6.5, 2.5, 'E')], { x: 4, y: 2 }, KNIFE);
    const angle = e0(w).angle;
    run(w, 10, SNEAK);
    run(w, 10, { ...SNEAK, strafe: -1 });
    expect(w.player.pos.y).toBeCloseTo(2.5, 9);
    expect(e0(w).state).toBe('stand');
    expect(e0(w).angle).toBe(angle);
    // Sneak up to his back (facing east, forward) and stab.
    const fwd: Command = { ...IDLE, forward: 1, sneak: true };
    for (let i = 0; i < 300 && dist(w.player.pos, e0(w).pos) > 0.8; i++) run(w, 1, fwd);
    expect(e0(w).state).toBe('stand');
    expect(e0(w).angle).toBe(angle);
    run(w, 1, { ...IDLE, fire: true, firePressed: true });
    expect(e0(w).state).toBe('dead');
  });

  it('a walk 4 tiles behind him is not heard', () => {
    const w = mk(HALL, [guard(6.5, 2.5, 'E')], { x: 2, y: 2 });
    const angle = e0(w).angle;
    run(w, 8, WALK);
    expect(e0(w).state).toBe('stand');
    expect(e0(w).angle).toBe(angle);
  });

  it('a closed door stops footsteps (an open one lets them through)', () => {
    // Player at (5,2), right in front of the door; the guard just behind it at (7,2): 2 steps through the door.
    const w = mk(ROOMS, [guard(7.5, 2.5, 'E')], { x: 5, y: 2 });
    run(w, 8, WALK);
    expect(e0(w).state).toBe('stand');
    expect(e0(w).angle).toBe(0);

    const open = mk(ROOMS, [guard(7.5, 2.5, 'E')], { x: 5, y: 2 });
    const d = open.doors[0]!;
    d.open = 1;
    d.state = 'open';
    moveAndHear(open, WALK);
    expect(e0(open).state).toBe('investigate');
  });

  it('sneaking makes no noise even right next to an investigating guard', () => {
    const w = mk(HALL, [guard(6.5, 2.5, 'E')], { x: 4, y: 2 });
    moveAndHear(w, WALK);
    const target = { ...e0(w).investigate! };
    w.player.pos = { x: 5.5, y: 1.5 };
    moveAndHear(w, SNEAK);
    expect(e0(w).investigate).toEqual(target);
  });

  it('an inactive boss and a boss dog never hear footsteps', () => {
    // The player stands 2 tiles east of the boss, outside his arena, behind him (he faces west).
    const level = parseLevel({
      id: 't',
      name: 'T',
      grid: BOSS_GRID,
      objects: [
        { type: 'boss', id: 'ratzenhuber', x: 9.5, y: 4.5, facing: 'W', arena: { x0: 5, y0: 1, x1: 9, y1: 7 } },
        { type: 'enemy', kind: 'dog', x: 11.5, y: 2.5, facing: 'N' },
      ],
      player: { x: 11, y: 4, facing: 'E' },
    });
    const w = createWorld(level, 4, DEFAULT_LOADOUT);
    w.player.god = true;
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    const dog = w.enemies.find((e) => e.kind === 'dog')!;
    dog.owner = boss.id;
    const bossAngle = boss.angle;
    const dogAngle = dog.angle;
    const ev = run(w, 5, WALK);
    expect(boss.boss!.active).toBe(false);
    expect(boss.state).toBe('stand');
    expect(boss.angle).toBe(bossAngle);
    expect(dog.state).toBe('stand');
    expect(dog.angle).toBe(dogAngle);
    expect(ev).toEqual([]);
    // Without its owner the same dog hears them.
    delete dog.owner;
    moveAndHear(w, WALK);
    expect(dog.state).toBe('investigate');
  });

  it('is deterministic: two runs with footsteps near enemies give the same hash', () => {
    const play = (): { hash: string; investigated: boolean } => {
      const w = mk(BEND, [guard(3.5, 1.5, 'E'), guard(6.5, 1.5, 'W', [{ x: 6, y: 1 }, { x: 4, y: 1 }])], { x: 1, y: 3, facing: 'N' });
      let investigated = false;
      for (let i = 0; i < 600; i++) {
        const cmd: Command = i % 90 < 15 ? { ...IDLE, forward: 1 } : i % 90 < 30 ? { ...IDLE, forward: -1 } : IDLE;
        run(w, 1, cmd);
        if (w.enemies.some((e) => e.state === 'investigate')) investigated = true;
      }
      return { hash: hashWorld(w), investigated };
    };
    const a = play();
    const b = play();
    expect(a.investigated).toBe(true);
    expect(a.hash).toBe(b.hash);
  });
});

describe('investigate', () => {
  it('walks to the heard spot, looks around for SEARCH_TIME, then returns to its post and stands with its spawn facing', () => {
    const w = mk(BEND, [guard(3.5, 1.5, 'E')], { x: 1, y: 2, facing: 'S' });
    const home = { ...e0(w).pos };
    run(w, 1, { ...IDLE, forward: 1 });
    expect(e0(w).state).toBe('investigate');
    const heard = { ...e0(w).investigate! };
    expect(Math.floor(heard.x)).toBe(1);
    expect(Math.floor(heard.y)).toBe(2);
    // The player slips round the corner out of sight.
    w.player.pos = { ...HIDE };

    // Walk: until the target is cleared it moves towards the tile of the heard spot.
    let n = 0;
    while (e0(w).investigate && n < ticks(5)) {
      run(w, 1);
      n++;
    }
    expect(e0(w).state).toBe('investigate');
    expect(e0(w).investigate).toBeUndefined();
    expect(dist(e0(w).pos, { x: 1.5, y: 2.5 })).toBeLessThan(1e-6);
    expect(e0(w).path).toEqual([]);

    // Look around in place for SEARCH_TIME.
    const at = { ...e0(w).pos };
    const a0 = e0(w).angle;
    run(w, 1);
    expect(e0(w).angle).not.toBe(a0);
    const look = 1 + ticksIn(w, 'investigate');
    expect(Math.abs(look - ticks(SEARCH_TIME))).toBeLessThanOrEqual(2);
    expect(e0(w).state).toBe('return');
    expect(e0(w).investigate).toBeUndefined();
    expect(dist(at, { x: 1.5, y: 2.5 })).toBeLessThan(1e-6);

    // Back at the post, facing east as at spawn.
    ticksIn(w, 'return');
    expect(e0(w).state).toBe('stand');
    expect(dist(e0(w).pos, home)).toBeLessThan(1e-6);
    expect(e0(w).angle).toBe(0);
  });

  it('a patroller that investigated goes back to its route', () => {
    // Patrol between (3,1) and (6,1); it starts on (3,1) heading east.
    const route = [{ x: 3, y: 1 }, { x: 6, y: 1 }];
    const w = mk(BEND, [guard(3.5, 1.5, 'E', route)], { x: 1, y: 2, facing: 'S' });
    run(w, 1, { ...IDLE, forward: 1 });
    expect(e0(w).state).toBe('investigate');
    w.player.pos = { ...HIDE };
    ticksIn(w, 'investigate');
    expect(e0(w).state).toBe('patrol');
    expect(e0(w).patrol).toEqual([{ x: 3.5, y: 1.5 }, { x: 6.5, y: 1.5 }]);
    // It walks the route again: it reaches the far waypoint.
    let reached = false;
    for (let i = 0; i < ticks(10) && !reached; i++) {
      run(w, 1);
      if (dist(e0(w).pos, { x: 6.5, y: 1.5 }) < 1e-6) reached = true;
    }
    expect(reached).toBe(true);
    expect(e0(w).state).toBe('patrol');
  });

  it('a target without a path: it looks around at once, then returns to duty', () => {
    // The player is sealed in the pocket: never in sight, never heard.
    const w = mk(POCKET_HALL, [guard(6.5, 2.5, 'E')], { x: 1, y: 5 });
    const g = e0(w);
    const home = { ...g.pos };
    startInvestigating(w, g, POCKET);
    expect(g.angle).toBeCloseTo(angleTo(home, POCKET), 12);
    run(w, 1);
    expect(g.state).toBe('investigate');
    expect(g.investigate).toBeUndefined();
    expect(g.path).toEqual([]);
    const a = g.angle;
    run(w, 1);
    expect(g.angle).not.toBe(a);
    const look = 2 + ticksIn(w, 'investigate');
    expect(Math.abs(look - ticks(SEARCH_TIME))).toBeLessThanOrEqual(2);
    // It never moved: back at its post at once.
    expect(dist(g.pos, home)).toBeLessThan(1e-6);
    run(w, 2);
    expect(g.state).toBe('stand');
    expect(g.angle).toBe(0);
  });
});

describe('startInvestigating', () => {
  it('enters investigate from stand with an immediate path search', () => {
    const w = mk(HALL, [guard(6.5, 2.5, 'E')], { x: 1, y: 1 });
    const g = e0(w);
    g.repath = 0.3;
    startInvestigating(w, g, { x: 3.2, y: 2.7 });
    expect(g.state).toBe('investigate');
    expect(g.stateTime).toBe(0);
    expect(g.investigate).toEqual({ x: 3.2, y: 2.7 });
    expect(g.path).toEqual([]);
    expect(g.repath).toBe(0);
    expect(g.angle).toBeCloseTo(angleTo(g.pos, { x: 3.2, y: 2.7 }), 12);
  });

  it('a new noise in the same tile changes nothing; one in another tile retargets, drops the path, keeps repath', () => {
    const w = mk(HALL, [guard(9.5, 2.5, 'E')], { x: 1, y: 1 });
    w.player.pos = { x: 10.5, y: 3.5 }; // behind him, never in sight while he walks west
    const g = e0(w);
    startInvestigating(w, g, { x: 3.2, y: 2.7 });
    run(w, 3);
    expect(g.path.length).toBeGreaterThan(0);
    const path = g.path;
    const angle = g.angle;
    const repath = g.repath;
    expect(repath).toBeGreaterThan(0);
    startInvestigating(w, g, { x: 3.8, y: 2.1 });
    expect(g.investigate).toEqual({ x: 3.2, y: 2.7 });
    expect(g.path).toBe(path);
    expect(g.angle).toBe(angle);

    startInvestigating(w, g, { x: 4.5, y: 1.5 });
    expect(g.state).toBe('investigate');
    expect(g.investigate).toEqual({ x: 4.5, y: 1.5 });
    expect(g.path).toEqual([]);
    expect(g.repath).toBe(repath);
    expect(g.angle).toBeCloseTo(angleTo(g.pos, { x: 4.5, y: 1.5 }), 12);
    // The new path is planned only once the repath timer has run out.
    run(w, 1);
    expect(g.path).toEqual([]);
    run(w, ticks(REPATH_INTERVAL));
    expect(g.path.length).toBeGreaterThan(0);
  });

  it('a new noise while looking around sets a new target; the look-around restarts after arriving', () => {
    const w = mk(POCKET_HALL, [guard(6.5, 2.5, 'E')], { x: 1, y: 5 });
    const g = e0(w);
    startInvestigating(w, g, POCKET);
    run(w, ticks(2)); // looking around for about 2 s
    expect(g.investigate).toBeUndefined();
    startInvestigating(w, g, { x: 4.5, y: 2.5 });
    expect(g.investigate).toEqual({ x: 4.5, y: 2.5 });
    let n = 0;
    while (g.investigate && n < ticks(5)) {
      run(w, 1);
      n++;
    }
    expect(g.investigate).toBeUndefined();
    expect(dist(g.pos, { x: 4.5, y: 2.5 })).toBeLessThan(1e-6);
    // A full SEARCH_TIME from the arrival, not the 2 s left of the old look-around.
    expect(g.stateTime).toBeLessThan(2 * DT);
    const look = ticksIn(w, 'investigate');
    expect(Math.abs(look - ticks(SEARCH_TIME))).toBeLessThanOrEqual(2);
  });
});

describe('an investigating enemy reacts like one on duty', () => {
  it('a player shot alerts it', () => {
    const w = mk(POCKET_HALL, [guard(6.5, 2.5, 'E')], { x: 1, y: 2 });
    w.player.pos = { x: 1.5, y: 1.5 };
    startInvestigating(w, e0(w), { x: 10.5, y: 2.5 }); // faces east, away from the player
    const ev = run(w, 1, { ...IDLE, fire: true, firePressed: true });
    expect(ev.some((x) => x.t === 'shot')).toBe(true);
    expect(e0(w).state).toBe('alerted');
    expect(e0(w).investigate).toBeUndefined();
  });

  it('the alarm sends it to search', () => {
    const w = mk(POCKET_HALL, [guard(6.5, 2.5, 'E')], { x: 1, y: 5 });
    startInvestigating(w, e0(w), { x: 9.5, y: 2.5 });
    triggerAlarm(w);
    expect(e0(w).state).toBe('search');
    expect(e0(w).investigate).toBeUndefined();
  });

  it('the knife from behind kills it in one blow', () => {
    // Investigating east, the player right behind it (west), facing it.
    const w = mk(POCKET_HALL, [guard(6.5, 2.5, 'E')], { x: 5, y: 2 }, KNIFE);
    w.player.pos = { x: 5.8, y: 2.5 };
    startInvestigating(w, e0(w), { x: 10.5, y: 2.5 });
    run(w, 1, { ...IDLE, fire: true, firePressed: true });
    expect(e0(w).state).toBe('dead');
  });

  it('a hit makes it fight (chase, or pain first)', () => {
    const outcomes = new Set<AiState>();
    for (let seed = 1; seed <= 20; seed++) {
      const w = mk(POCKET_HALL, [guard(6.5, 2.5, 'E')], { x: 1, y: 2 }, DEFAULT_LOADOUT, seed);
      startInvestigating(w, e0(w), { x: 10.5, y: 2.5 });
      damageEnemy(w, 0, 1);
      expect(['chase', 'pain']).toContain(e0(w).state);
      expect(e0(w).lastSeen).toEqual(w.player.pos);
      expect(e0(w).investigate).toBeUndefined();
      outcomes.add(e0(w).state);
    }
    expect(outcomes.has('chase')).toBe(true);
  });

  it('sight alerts it and its partner', () => {
    // The investigating guard at (6,2) turns west to the player; its partner at (8,2) faces east and cannot see him.
    const w = mk(HALL, [guard(6.5, 2.5, 'E'), guard(8.5, 2.5, 'E')], { x: 2, y: 2 });
    expect(e0(w).partner).toBe(1);
    startInvestigating(w, e0(w), { x: 3.5, y: 2.5 });
    const ev = run(w, 1);
    expect(e0(w).state).toBe('alerted');
    expect(w.enemies[1]!.state).toBe('alerted');
    expect(ev.filter((x) => x.t === 'alert').map((x) => (x.t === 'alert' ? x.enemy : -1))).toEqual([0, 1]);
  });
});

describe('an investigating enemy in a head-on jam', () => {
  // A 1-wide corridor (row 1, x 1..18) with a dead-end pocket going south at x=16; the player is sealed in (1,5).
  const CORRIDOR = [
    '####################',
    '#..................#',
    '################.###',
    '################.###',
    '####################',
    '#.##################',
    '####################',
  ];
  const PLAYER = { x: 1, y: 5 };

  /** Ticks (from the start of `run`) on which `e` starts giving way. */
  function giveWayStarts(w: World, e: Enemy, n: number, until: () => boolean = () => false): number[] {
    const starts: number[] = [];
    let prev = e.giveWay;
    for (let t = 0; t < n && !until(); t++) {
      run(w, 1);
      if (prev === 0 && e.giveWay > 0) starts.push(t);
      prev = e.giveWay;
    }
    return starts;
  }

  it('gives way at most RETURN_MAX_GIVE_WAYS times to a patroller, then ends its walk and looks around', () => {
    // Patroller (id 0, the lower id, so it never gives way) walks east; the investigator (id 1) walks west to (1,1).
    const w = mk(CORRIDOR, [guard(2.5, 1.5, 'E', [{ x: 2, y: 1 }, { x: 17, y: 1 }]), guard(12.5, 1.5, 'W')], PLAYER);
    const inv = w.enemies[1]!;
    startInvestigating(w, inv, { x: 1.5, y: 1.5 });
    const starts = giveWayStarts(w, inv, ticks(20), () => inv.state !== 'investigate');
    expect(starts.length).toBe(RETURN_MAX_GIVE_WAYS);
    // The walk ended short of the heard spot, in the corridor: it looks around there and then returns to duty.
    expect(inv.investigate).toBeUndefined();
    expect(inv.pos.x).toBeGreaterThan(3);
    expect(inv.state).toBe('return');
  });

  it('a retarget while giving way keeps the back-off, so the returner it jammed with still reaches its post', () => {
    // Returner (id 0) walks east to its post at (18,1); the investigator (id 1) walks west to (1,1) and meets it.
    const w = mk(CORRIDOR, [guard(18.5, 1.5, 'W'), guard(12.5, 1.5, 'W')], PLAYER);
    const [ret, inv] = [w.enemies[0]!, w.enemies[1]!];
    ret.pos = { x: 3.5, y: 1.5 };
    setState(ret, 'return');
    ret.path = [];
    ret.repath = 0;
    startInvestigating(w, inv, { x: 1.5, y: 1.5 });
    for (let i = 0; i < ticks(10) && inv.giveWay === 0; i++) run(w, 1);
    expect(inv.giveWay).toBeGreaterThan(0);
    expect(inv.blockedBy).toBe(ret.id);
    // The returner has been held up almost long enough for its next jam check, which then falls inside the give-way
    // (the phase depends on when the two met; here it is set). A noise in the dead-end pocket retargets the investigator.
    ret.blocked = BLOCKED_REPATH_TIME - DT / 2;
    const giveWay = inv.giveWay;
    startInvestigating(w, inv, { x: 16.5, y: 3.5 });
    expect(inv.investigate).toEqual({ x: 16.5, y: 3.5 });
    expect(inv.giveWay).toBe(giveWay);
    expect(inv.blockedBy).toBe(ret.id);
    const x = inv.pos.x;
    run(w, 1);
    expect(inv.pos.x).toBeGreaterThan(x); // still backing away east
    expect(ret.state).toBe('return');
    for (let i = 0; i < ticks(20) && ret.state === 'return'; i++) run(w, 1);
    expect(ret.state).toBe('stand');
    expect(dist(ret.pos, { x: 18.5, y: 1.5 })).toBeLessThan(1e-6);
  });
});
