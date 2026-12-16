import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../../src/core/math';
import { createRng } from '../../../src/core/rng';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject, LevelSource } from '../../../src/level/types';
import { enemySpeed } from '../../../src/sim/ai/fsm';
import { lineOfSight } from '../../../src/sim/ai/perception';
import { hashWorld } from '../../../src/sim/hash';
import {
  CHASE_HOLD_DIST,
  DOOR_PASSABLE_OPEN,
  ENEMY_ATTACK_RANGE,
  ENEMY_RADIUS,
  ENEMY_RUN_SPEED,
  ENEMY_SPEED,
  PARTNER_DIST,
  PLAYER_RADIUS,
  REACTION,
  REPATH_INTERVAL,
  SEARCH_TIME,
} from '../../../src/sim/tuning';
import type { Command, SimEvent, World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../../src/sim/world';

const HALL = ['############', '#..........#', '#..........#', '#..........#', '############'];

function mk(grid: string[], objects: LevelObject[], player = { x: 1, y: 2 }, seed = 3): World {
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'E' } }),
    seed,
    DEFAULT_LOADOUT,
  );
}

function run(w: World, n: number, cmd: Command = IDLE): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

const alerts = (ev: SimEvent[]) => ev.filter((e) => e.t === 'alert');

/** Steps until enemy 0 is in `state` (at most 20 s), failing otherwise. */
function untilState(w: World, state: string): void {
  for (let i = 0; i < 1200 && w.enemies[0]!.state !== state; i++) run(w, 1);
  expect(w.enemies[0]!.state).toBe(state);
}

describe('enemy state machine', () => {
  it('patrol loops waypoints', () => {
    // The player is sealed into a pocket below the patrol room, out of sight.
    const grid = ['##########', '#........#', '#........#', '##########', '#.########', '##########'];
    const w = mk(
      grid,
      [
        {
          type: 'enemy',
          kind: 'guard',
          x: 2.5,
          y: 1.5,
          facing: 'E',
          patrol: [
            { x: 7.2, y: 1.9 }, // waypoints are tiles: the guard walks to the tile centre (7.5, 1.5)
            { x: 7.5, y: 2.5 },
            { x: 2.5, y: 2.5 },
          ],
        },
      ],
      { x: 1, y: 4 },
    );
    const e = w.enemies[0]!;
    expect(e.state).toBe('patrol');
    expect(e.patrol).toEqual([
      { x: 7.5, y: 1.5 },
      { x: 7.5, y: 2.5 },
      { x: 2.5, y: 2.5 },
    ]);
    const visits: number[] = [];
    for (let i = 0; i < 60 * 30; i++) {
      step(w, IDLE);
      const at = e.patrol.findIndex((p) => Math.hypot(p.x - e.pos.x, p.y - e.pos.y) < 1e-6);
      if (at >= 0 && visits[visits.length - 1] !== at) visits.push(at);
    }
    expect(visits.slice(0, 7)).toEqual([0, 1, 2, 0, 1, 2, 0]);
    expect(e.state).toBe('patrol');
  });

  it('alert propagates to partner', () => {
    const w = mk(HALL, [
      { type: 'enemy', kind: 'guard', x: 6.5, y: 2.5, facing: 'W' }, // sees the player
      { type: 'enemy', kind: 'guard', x: 7.5, y: 2.5, facing: 'E' }, // back to the player
      { type: 'enemy', kind: 'guard', x: 10.5, y: 1.5, facing: 'E' }, // too far to be a partner
    ]);
    const [a, b, c] = w.enemies;
    expect(a!.partner).toBe(1);
    expect(b!.partner).toBe(0);
    expect(c!.partner).toBeUndefined();
    const ev = run(w, 1);
    expect(a!.state).toBe('alerted');
    expect(b!.state).toBe('alerted');
    expect(c!.state).toBe('stand');
    expect(alerts(ev)).toEqual([
      { t: 'alert', enemy: 0 },
      { t: 'alert', enemy: 1 },
    ]);
    expect(b!.lastSeen).toEqual(w.player.pos);
    for (const e of [a!, b!]) {
      expect(e.reaction).toBeGreaterThanOrEqual(REACTION[0]);
      expect(e.reaction).toBeLessThan(REACTION[1]);
    }
    expect(a!.reaction).not.toBe(b!.reaction);
  });

  it('reaction delay before chase', () => {
    expect(REACTION).toEqual([0.4, 0.8]);
    const w = mk(HALL, [{ type: 'enemy', kind: 'guard', x: 9.5, y: 2.5, facing: 'W' }]);
    const e = w.enemies[0]!;
    const ev = run(w, 1);
    expect(alerts(ev)).toEqual([{ t: 'alert', enemy: 0 }]);
    expect(e.state).toBe('alerted');
    const start = { ...e.pos };
    let ticks = 1;
    while (e.state === 'alerted' && ticks < 200) {
      run(w, 1);
      ticks++;
      if (e.state === 'alerted') expect(e.pos).toEqual(start);
    }
    expect(['chase', 'attack']).toContain(e.state);
    expect(ticks / 60).toBeGreaterThanOrEqual(e.reaction);
    expect(ticks / 60).toBeLessThanOrEqual(e.reaction + 3 / 60);
    expect(alerts(run(w, 30))).toEqual([]);
    expect(e.state).not.toBe('alerted');
  });

  it('pairs partners greedily in id order within PARTNER_DIST; the boss is never partnered', () => {
    expect(PARTNER_DIST).toBe(2);
    const grid = ['############', '#..........#', '#..........#', '#..........#', '#..........#', '############'];
    const w = mk(grid, [
      { type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'E' },
      { type: 'enemy', kind: 'guard', x: 4.5, y: 1.5, facing: 'E' }, // 2.0 from #0
      { type: 'enemy', kind: 'guard', x: 5.5, y: 1.5, facing: 'E' }, // 1.0 from #1, but #1 is taken
      { type: 'enemy', kind: 'dog', x: 7.5, y: 1.5, facing: 'E' }, // 2.0 from #2
      { type: 'boss', id: 'ratzenhuber', x: 9.5, y: 4.5, facing: 'W', arena: { x0: 1, y0: 1, x1: 10, y1: 4 } },
      { type: 'enemy', kind: 'soldier', x: 9.5, y: 3.5, facing: 'E' }, // next to the boss only
    ]);
    expect(w.enemies.map((e) => e.partner)).toEqual([1, 0, 3, 2, undefined, undefined]);
    expect(w.enemies[4]!.bossId).toBe('ratzenhuber');
    expect(w.enemies[0]!.bossId).toBeUndefined();
  });

  it('chase holds position within CHASE_HOLD_DIST of a visible player', () => {
    const w = mk(HALL, [{ type: 'enemy', kind: 'guard', x: 9.5, y: 2.5, facing: 'W' }]);
    const e = w.enemies[0]!;
    const d = () => Math.hypot(e.pos.x - w.player.pos.x, e.pos.y - w.player.pos.y);
    for (let i = 0; i < 60 * 6 + 30; i++) {
      run(w, 1);
      expect(d()).toBeGreaterThan(CHASE_HOLD_DIST - ENEMY_SPEED.guard / 60 - 1e-9);
    }
    expect(d()).toBeLessThanOrEqual(ENEMY_ATTACK_RANGE);
  });

  it('repaths at most every REPATH_INTERVAL while the player keeps moving', () => {
    const grid = ['#'.repeat(30), `#${'.'.repeat(28)}#`, `#${'.'.repeat(28)}#`, `#${'.'.repeat(28)}#`, '#'.repeat(30)];
    const w = mk(grid, [{ type: 'enemy', kind: 'guard', x: 18.5, y: 2.5, facing: 'W' }]);
    const e = w.enemies[0]!;
    untilState(w, 'chase');
    // The guard now runs in chase and would reach attack range within the window; an attack drops the path on its way
    // back to chase. This test measures only the repath rate while chasing, so the guard never attacks.
    e.cooldown = 1e9;
    const changes: number[] = [];
    let path = e.path;
    for (let i = 0; i < 240; i++) {
      // Hop between rows every tick: the player's tile changes constantly.
      w.player.pos = { x: 1.5 + (i % 2) * 0.01, y: 1.5 + (i % 3) };
      run(w, 1);
      if (e.path !== path) {
        changes.push(w.tick);
        path = e.path;
      }
    }
    expect(changes.length).toBeGreaterThan(3);
    for (let i = 1; i < changes.length; i++) {
      expect(changes[i]! - changes[i - 1]!).toBeGreaterThanOrEqual(Math.round(REPATH_INTERVAL * 60));
    }
  });

  it('loses the player, searches at lastSeen, then stands after SEARCH_TIME', () => {
    expect(SEARCH_TIME).toBe(4);
    // A sealed pocket at (1,5) to hide the player in.
    const grid = ['############', '#..........#', '#..........#', '#..........#', '############', '#.##########', '############'];
    const w = mk(grid, [{ type: 'enemy', kind: 'guard', x: 9.5, y: 2.5, facing: 'W' }], { x: 1, y: 2 });
    const e = w.enemies[0]!;
    untilState(w, 'chase');
    run(w, 10);
    const seen = { ...w.player.pos };
    w.player.pos = { x: 1.5, y: 5.5 };
    let ticks = 0;
    while ((e.state === 'chase' || e.state === 'attack') && ticks < 600) {
      run(w, 1);
      ticks++;
    }
    expect(e.state).toBe('search');
    expect(Math.floor(e.pos.x)).toBe(Math.floor(seen.x));
    expect(Math.floor(e.pos.y)).toBe(Math.floor(seen.y));
    const where = { ...e.pos };
    const angles = new Set<number>();
    let searchTicks = 0;
    while (e.state === 'search' && searchTicks < 600) {
      run(w, 1);
      angles.add(Math.round(e.angle * 10));
      searchTicks++;
    }
    expect(e.state).toBe('stand');
    expect(searchTicks / 60).toBeGreaterThanOrEqual(SEARCH_TIME);
    expect(searchTicks / 60).toBeLessThanOrEqual(SEARCH_TIME + 3 / 60);
    expect(angles.size).toBeGreaterThan(20); // it turned around while searching
    expect(e.pos).toEqual(where);
  });

  it('a searching enemy that sees the player chases at once, without a new alert', () => {
    const grid = ['############', '#..........#', '#..........#', '#..........#', '############', '#.##########', '############'];
    const w = mk(grid, [{ type: 'enemy', kind: 'guard', x: 9.5, y: 2.5, facing: 'W' }], { x: 1, y: 2 });
    const e = w.enemies[0]!;
    untilState(w, 'chase');
    w.player.pos = { x: 1.5, y: 5.5 };
    untilState(w, 'search');
    // Put the player back in the room; the turning enemy finds it.
    w.player.pos = { x: 6.5, y: 2.5 };
    const ev: SimEvent[] = [];
    let n = 0;
    while (e.state === 'search' && n < 300) {
      ev.push(...run(w, 1));
      n++;
    }
    expect(e.state).toBe('chase');
    expect(alerts(ev)).toEqual([]);
  });

  it('opens an unlocked door on its path and waits for it', () => {
    const grid = ['##########', '#...#....#', '#...D....#', '#...#....#', '##########', '#.########', '##########'];
    const w = mk(
      grid,
      [{ type: 'enemy', kind: 'guard', x: 2.5, y: 2.5, facing: 'E', patrol: [{ x: 7.5, y: 2.5 }] }],
      { x: 1, y: 5 },
    );
    const e = w.enemies[0]!;
    const door = w.doors[0]!;
    const ev: SimEvent[] = [];
    for (let i = 0; i < 440; i++) {
      ev.push(...run(w, 1));
      // Its body never overlaps the door tile while the door is not passable.
      if (e.pos.x + ENEMY_RADIUS > 4 && e.pos.x - ENEMY_RADIUS < 5) expect(door.open).toBeGreaterThanOrEqual(DOOR_PASSABLE_OPEN);
    }
    expect(ev.filter((x) => x.t === 'door' && x.open)).toEqual([{ t: 'door', x: 4, y: 2, open: true }]);
    expect(e.pos).toEqual({ x: 7.5, y: 2.5 });
    expect(door.state === 'open' || door.state === 'closing' || door.state === 'closed').toBe(true);
  });

  it('never walks through a locked door', () => {
    const grid = ['##########', '#...#....#', '#...B....#', '#...#....#', '##########', '#.########', '##########'];
    const w = mk(
      grid,
      [{ type: 'enemy', kind: 'guard', x: 2.5, y: 2.5, facing: 'E', patrol: [{ x: 7.5, y: 2.5 }] }],
      { x: 1, y: 5 },
    );
    const ev = run(w, 600);
    expect(ev.some((x) => x.t === 'door')).toBe(false);
    expect(w.enemies[0]!.pos.x).toBeLessThan(4);
    expect(w.doors[0]!.state).toBe('closed');
  });

  it('is deterministic with enemies chasing', () => {
    const level: LevelSource = {
      id: 't',
      name: 'T',
      grid: ['##############', '#......#.....#', '#......D.....#', '#......#.....#', '##############'],
      objects: [
        { type: 'enemy', kind: 'guard', x: 5.5, y: 1.5, facing: 'W' },
        { type: 'enemy', kind: 'soldier', x: 5.5, y: 3.5, facing: 'W' },
        { type: 'enemy', kind: 'dog', x: 11.5, y: 2.5, facing: 'W', patrol: [{ x: 9.5, y: 1.5 }, { x: 9.5, y: 3.5 }] },
      ],
      player: { x: 1, y: 2, facing: 'E' },
    };
    const r = createRng(99);
    const pick = (): -1 | 0 | 1 => (Math.floor(r.next() * 3) - 1) as -1 | 0 | 1;
    const cmds: Command[] = [];
    for (let i = 0; i < 900; i++) {
      cmds.push({ forward: pick(), strafe: pick(), turn: (r.next() - 0.5) * 0.2, fire: false, use: r.next() < 0.05 });
    }
    const sim = () => {
      const w = createWorld(parseLevel(level), 5, DEFAULT_LOADOUT);
      const states = new Set<string>();
      for (const c of cmds) {
        step(w, c);
        takeEvents(w);
        for (const e of w.enemies) states.add(e.state);
      }
      return { hash: hashWorld(w), states };
    };
    const a = sim();
    const b = sim();
    expect(a.hash).toBe(b.hash);
    expect(a.states.has('chase')).toBe(true);
  });

  it('two enemies chasing through a one-tile corridor neither overlap nor deadlock', () => {
    // Left room with the player, a 1-tile corridor, right room with two guards on both sides of the corridor mouth:
    // both head for the same mouth tile and jam there first.
    const grid = ['##################', '#...#########....#', '#................#', '#...#########....#', '##################'];
    const w = mk(
      grid,
      [
        { type: 'enemy', kind: 'guard', x: 13.5, y: 1.5, facing: 'S' },
        { type: 'enemy', kind: 'guard', x: 13.5, y: 3.5, facing: 'N' },
      ],
      { x: 1, y: 2 },
    );
    const [a, b] = w.enemies;
    for (const e of [a!, b!]) {
      e.state = 'chase';
      e.lastSeen = { ...w.player.pos };
    }
    const dist = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.y - q.y);
    let reached = -1;
    for (let i = 0; i < 60 * 15; i++) {
      run(w, 1);
      expect(dist(a!.pos, b!.pos)).toBeGreaterThanOrEqual(2 * ENEMY_RADIUS - 1e-9);
      for (const e of [a!, b!]) expect(dist(e.pos, w.player.pos)).toBeGreaterThanOrEqual(ENEMY_RADIUS + PLAYER_RADIUS - 1e-9);
      const front = Math.min(dist(a!.pos, w.player.pos), dist(b!.pos, w.player.pos));
      if (reached < 0 && front <= CHASE_HOLD_DIST + 0.05) reached = i;
    }
    expect(reached).toBeGreaterThan(0);
    expect(reached).toBeLessThan(60 * 12);
    // The one behind followed into the corridor instead of staying stuck at its mouth.
    expect(Math.max(dist(a!.pos, w.player.pos), dist(b!.pos, w.player.pos))).toBeLessThan(CHASE_HOLD_DIST + 1.5);
  });

  it('walk distance and moved flag follow the movement', () => {
    const w = mk(HALL, [{ type: 'enemy', kind: 'guard', x: 9.5, y: 2.5, facing: 'W' }]);
    const e = w.enemies[0]!;
    expect(e.walk).toBe(0);
    expect(e.moved).toBe(false);
    untilState(w, 'chase');
    run(w, 30);
    expect(e.moved).toBe(true);
    expect(e.walk).toBeCloseTo(9.5 - e.pos.x, 6);
  });
});

describe('blocked paths and stale jam state (fix round 1)', () => {
  // A corridor with a brass door at (5,1); the player is sealed in a pocket at (1,3), out of sight.
  const LOCKED = ['############', '#....B.....#', '############', '#.##########', '############'];

  /** The player just went through with the key: the door is fully open and about to close. */
  function closingSoon(w: World): void {
    const d = w.doors[0]!;
    d.state = 'open';
    d.open = 1;
    d.timer = 0.5;
  }

  it('chase path through a locked door that closes → search', () => {
    const w = mk(LOCKED, [{ type: 'enemy', kind: 'guard', x: 1.5, y: 1.5, facing: 'E' }], { x: 1, y: 3 });
    const e = w.enemies[0]!;
    closingSoon(w);
    e.state = 'chase';
    e.lastSeen = { x: 9.5, y: 1.5 };
    const states = new Set<string>();
    for (let i = 0; i < 60 * 20; i++) {
      run(w, 1);
      states.add(e.state);
      expect(e.pos.x + ENEMY_RADIUS).toBeLessThanOrEqual(5); // never inside the closed locked door
    }
    expect(w.doors[0]!.state).toBe('closed');
    expect(states.has('search')).toBe(true);
    expect(e.state).not.toBe('chase');
  });

  it('patrol path through a locked door that closes moves on to the next waypoint', () => {
    const w = mk(
      LOCKED,
      [{ type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'E', patrol: [{ x: 9.5, y: 1.5 }, { x: 1.5, y: 1.5 }] }],
      { x: 1, y: 3 },
    );
    const e = w.enemies[0]!;
    closingSoon(w);
    run(w, 60 * 20);
    expect(w.doors[0]!.state).toBe('closed');
    // It gave up on the far waypoint and walked back to the near one.
    expect(e.pos).toEqual({ x: 1.5, y: 1.5 });
    expect(e.state).toBe('patrol');
  });

  it('a pushwall coming to rest on a planned path makes the enemy go round it', () => {
    // Two routes from (1,1) to (8,1): the top row and the loop through row 3.
    const grid = ['##########', '#........#', '#.######.#', '#........#', '##########', '#.########', '##########'];
    const w = mk(grid, [{ type: 'enemy', kind: 'guard', x: 1.5, y: 1.5, facing: 'E', patrol: [{ x: 8.5, y: 1.5 }] }], {
      x: 1,
      y: 5,
    });
    const e = w.enemies[0]!;
    run(w, 1);
    expect(e.path).toContainEqual({ x: 5.5, y: 1.5 }); // planned along the top row
    w.grid.setTile(5, 1, 'pushwall'); // a pushwall stops there (as pushwalls.ts finish() leaves it)
    run(w, 60 * 15);
    expect(e.pos).toEqual({ x: 8.5, y: 1.5 });
  });

  it('a standing enemy with an old jam does not freeze a patrol that walks into it', () => {
    const grid = ['############', '#..........#', '############', '#.##########', '############'];
    const w = mk(
      grid,
      [
        { type: 'enemy', kind: 'guard', x: 5.5, y: 1.5, facing: 'E' }, // B, id 0, stands in the corridor
        { type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'E' }, // A, id 1, chases past B
      ],
      { x: 1, y: 3 },
    );
    const [b, a] = w.enemies;
    a!.state = 'chase';
    a!.lastSeen = { x: 9.5, y: 1.5 };
    run(w, 60 * 9);
    // A got stuck behind B, searched, and stood down.
    expect(a!.state).toBe('stand');
    expect(a!.blockedBy).toBeUndefined();
    // B now patrols west into A.
    b!.state = 'patrol';
    b!.patrol = [
      { x: 1.5, y: 1.5 },
      { x: 9.5, y: 1.5 },
    ];
    b!.patrolIdx = 0;
    b!.path = [];
    let farthest = b!.pos.x;
    for (let i = 0; i < 60 * 30; i++) {
      run(w, 1);
      farthest = Math.max(farthest, b!.pos.x);
    }
    // Blocked by a standing enemy, B skips the unreachable waypoint and walks to the other one.
    expect(farthest).toBe(9.5);
  });

  it('alerted enemy keeps facing the player during the reaction delay', () => {
    const w = mk(HALL, [{ type: 'enemy', kind: 'guard', x: 9.5, y: 2.5, facing: 'W' }]);
    const e = w.enemies[0]!;
    run(w, 1);
    expect(e.state).toBe('alerted');
    const spots = [
      { x: 2.5, y: 1.5 },
      { x: 3.5, y: 3.5 },
      { x: 5.5, y: 1.5 },
    ];
    for (let i = 0; e.state === 'alerted' && i < 20; i++) {
      w.player.pos = { ...spots[i % spots.length]! };
      run(w, 1);
      if (e.state === 'alerted') {
        expect(e.angle).toBeCloseTo(Math.atan2(w.player.pos.y - e.pos.y, w.player.pos.x - e.pos.x), 12);
      }
    }
  });
});

describe('narrow corridors, path drops and alerted facing (fix round 2)', () => {
  const dist = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.y - q.y);

  // Two 3x3 rooms joined by a 12-tile, one-tile-wide corridor on row 2; the player is sealed in a pocket at (1,5).
  const ROOMS = [
    '####################',
    '#...############...#',
    '#..................#',
    '#...############...#',
    '####################',
    '#.##################',
    '####################',
  ];

  /** Each guard patrols between the two rooms at the ends of the corridor; they meet head-on in the corridor. */
  function roomPatrols(): World {
    return mk(
      ROOMS,
      [
        { type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'E', patrol: [{ x: 17.5, y: 1.5 }, { x: 2.5, y: 1.5 }] },
        { type: 'enemy', kind: 'guard', x: 17.5, y: 3.5, facing: 'W', patrol: [{ x: 2.5, y: 3.5 }, { x: 17.5, y: 3.5 }] },
      ],
      { x: 1, y: 5 },
    );
  }

  /** Steps `w` for `ticks`, checking every tick that the guards never overlap, never give way and keep patrolling. */
  function runPatrols(w: World, ticks: number, onTick: (i: number) => void = () => {}): void {
    const [a, b] = w.enemies;
    for (let i = 0; i < ticks; i++) {
      run(w, 1);
      expect(dist(a!.pos, b!.pos)).toBeGreaterThanOrEqual(2 * ENEMY_RADIUS - 1e-6);
      for (const e of [a!, b!]) {
        expect(e.state).toBe('patrol');
        expect(e.giveWay).toBe(0);
      }
      onTick(i);
    }
  }

  it('head-on patrols in a one-tile corridor: the higher id turns round, no give-way, both keep patrolling', () => {
    const w = roomPatrols();
    const [a, b] = w.enemies;
    expect(a!.patrolDir).toBe(1);
    expect(b!.patrolDir).toBe(1);
    const reached = [new Set<number>(), new Set<number>()];
    let turned = false;
    runPatrols(w, 60 * 40, () => {
      for (const [k, e] of [a!, b!].entries()) {
        e.patrol.forEach((p, j) => {
          if (dist(e.pos, p) < 1e-6) reached[k]!.add(j);
        });
      }
      if (b!.patrolDir === -1) turned = true;
    });
    expect(reached[0]!.size).toBeGreaterThanOrEqual(2);
    expect(reached[1]!.size).toBeGreaterThanOrEqual(2);
    expect(turned).toBe(true);
  });

  it('head-on corridor patrols are deterministic', () => {
    const sim = () => {
      const w = roomPatrols();
      run(w, 60 * 40);
      return hashWorld(w);
    };
    expect(sim()).toBe(sim());
  });

  it('patrols in a corridor closed at both ends never deadlock at its end', () => {
    // The higher id reaches the end of its route with the lower id behind it and cannot turn back to where it
    // stands, so the lower id turns round instead (otherwise both would wait for each other for good).
    const grid = ['################', '#..............#', '################', '#.##############', '################'];
    const w = mk(
      grid,
      [
        { type: 'enemy', kind: 'guard', x: 1.5, y: 1.5, facing: 'E', patrol: [{ x: 14.5, y: 1.5 }, { x: 1.5, y: 1.5 }] },
        { type: 'enemy', kind: 'guard', x: 14.5, y: 1.5, facing: 'W', patrol: [{ x: 1.5, y: 1.5 }, { x: 14.5, y: 1.5 }] },
      ],
      { x: 1, y: 3 },
    );
    const walked = w.enemies.map((e) => e.walk);
    runPatrols(w, 60 * 40, (i) => {
      if ((i + 1) % (60 * 5) !== 0) return;
      // Both guards cover ground in every 5 s window.
      for (const [k, e] of w.enemies.entries()) {
        expect(e.walk - walked[k]!).toBeGreaterThan(2);
        walked[k] = e.walk;
      }
    });
  });

  it('three patrols crossing the corridor from a natural start never stand still for more than 3 s', () => {
    // Unseeded regression for the fix-round-3 knot: no hand-set jam state, just three patrols on ROOMS for 120 s.
    const w = mk(
      ROOMS,
      [
        { type: 'enemy', kind: 'guard', x: 5.5, y: 2.5, facing: 'E', patrol: [{ x: 17.5, y: 2.5 }, { x: 1.5, y: 2.5 }] },
        { type: 'enemy', kind: 'guard', x: 14.5, y: 2.5, facing: 'W', patrol: [{ x: 2.5, y: 3.5 }, { x: 17.5, y: 3.5 }] },
        { type: 'enemy', kind: 'guard', x: 9.5, y: 2.5, facing: 'E', patrol: [{ x: 17.5, y: 1.5 }, { x: 2.5, y: 1.5 }] },
      ],
      { x: 1, y: 5 },
    );
    const still = w.enemies.map(() => 0);
    let longestStill = 0;
    for (let i = 0; i < 60 * 120; i++) {
      run(w, 1);
      for (const [k, e] of w.enemies.entries()) {
        expect(e.state).toBe('patrol');
        still[k] = e.moved ? 0 : still[k]! + 1;
        longestStill = Math.max(longestStill, still[k]!);
      }
    }
    expect(longestStill).toBeLessThanOrEqual(60 * 3);
  });

  // The seeded positions, paths and jam counters below (blocked, blockedBy, repath) are a snapshot taken from a
  // natural run that knotted. They are what reproduces the knot: do not "simplify" them to round numbers or drop any.
  it('patrols knotted at a room mouth, the higher id just off its end waypoint, get moving again (fix round 3)', () => {
    // Replay of a knot seen on ROOMS: the lower id heads into the east room along row 2; the higher id has just left
    // its end waypoint (17.5,3.5) for the corridor and is still in that waypoint's tile. Their circles touch.
    const w = mk(
      ROOMS,
      [
        { type: 'enemy', kind: 'guard', x: 1.5, y: 2.5, facing: 'E', patrol: [{ x: 17.5, y: 2.5 }, { x: 1.5, y: 2.5 }] },
        { type: 'enemy', kind: 'guard', x: 17.5, y: 3.5, facing: 'W', patrol: [{ x: 2.5, y: 3.5 }, { x: 17.5, y: 3.5 }] },
      ],
      { x: 1, y: 5 },
    );
    const [lo, hi] = w.enemies;
    lo!.pos = { x: 16.81, y: 2.5 }; // heading for (17.5,2.5), walking the loop backwards
    lo!.patrolDir = -1;
    lo!.patrolIdx = 0;
    hi!.pos = { x: 17.05, y: 3.05 }; // heading for (2.5,3.5), one step off (17.5,3.5)
    hi!.patrolDir = -1;
    hi!.patrolIdx = 0;
    lo!.path = [{ x: 17.5, y: 2.5 }];
    hi!.path = [{ x: 16.5, y: 2.5 }];
    for (let x = 15.5; x > 3; x--) hi!.path.push({ x, y: 2.5 });
    hi!.path.push({ x: 2.5, y: 3.5 });
    // Already held up by each other, out of phase: the higher id has waited longer.
    lo!.blocked = 0.3;
    lo!.blockedBy = hi!.id;
    lo!.repath = 0.2;
    hi!.blocked = 0.72;
    hi!.blockedBy = lo!.id;
    expect(dist(lo!.pos, hi!.pos)).toBeGreaterThanOrEqual(2 * ENEMY_RADIUS);
    const start = w.enemies.map((e) => ({ ...e.pos }));
    const freedAt = [-1, -1];
    const still = [0, 0];
    let longestStill = 0;
    for (let i = 0; i < 60 * 60; i++) {
      run(w, 1);
      expect(dist(lo!.pos, hi!.pos)).toBeGreaterThanOrEqual(2 * ENEMY_RADIUS - 1e-6);
      for (const [k, e] of w.enemies.entries()) {
        expect(e.state).toBe('patrol');
        if (freedAt[k]! < 0 && dist(e.pos, start[k]!) > 0.05) freedAt[k] = i;
        still[k] = e.moved ? 0 : still[k]! + 1;
        longestStill = Math.max(longestStill, still[k]!);
      }
    }
    // Both move again within about 2 s, and nobody stands still for more than 3 s over the next minute.
    for (const t of freedAt) {
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(60 * 2);
    }
    expect(longestStill).toBeLessThanOrEqual(60 * 3);
  });

  it('dropping the path at a closed locked door clears the jam state', () => {
    const LOCKED = ['############', '#....B.....#', '############', '#.##########', '############'];
    const w = mk(
      LOCKED,
      [
        { type: 'enemy', kind: 'guard', x: 4.5, y: 1.5, facing: 'E', patrol: [{ x: 9.5, y: 1.5 }] },
        { type: 'enemy', kind: 'guard', x: 1.5, y: 1.5, facing: 'W' },
      ],
      { x: 1, y: 3 },
    );
    const e = w.enemies[0]!;
    const d = w.doors[0]!;
    d.state = 'open';
    d.open = 1;
    d.timer = 3;
    run(w, 1);
    expect(e.path[0]).toEqual({ x: 5.5, y: 1.5 }); // planned through the open door
    // The door slams shut while the enemy is marked as held up by enemy 1.
    d.state = 'closed';
    d.open = 0;
    d.timer = 0;
    e.blocked = 0.5;
    e.blockedBy = 1;
    run(w, 1);
    expect(e.path).toEqual([]);
    expect(e.blocked).toBe(0);
    expect(e.blockedBy).toBeUndefined();
  });

  it('an alerted enemy turns to the player only while it has line of sight', () => {
    // A pillar at (5,3)-(6,3) to hide the player behind.
    const grid = ['############', '#..........#', '#..........#', '#....##....#', '#..........#', '############'];
    const w = mk(grid, [{ type: 'enemy', kind: 'guard', x: 9.5, y: 1.5, facing: 'W' }], { x: 1, y: 1 });
    const e = w.enemies[0]!;
    run(w, 1);
    expect(e.state).toBe('alerted');
    const angle0 = e.angle;
    const seen0 = { ...e.lastSeen! };

    const hidden = { x: 4.5, y: 4.5 };
    expect(lineOfSight(w, e.pos, hidden)).toBe(false);
    w.player.pos = { ...hidden };
    for (let i = 0; i < 3; i++) {
      run(w, 1);
      expect(e.state).toBe('alerted');
      expect(e.angle).toBe(angle0);
      expect(e.lastSeen).toEqual(seen0);
    }

    const visible = { x: 3.5, y: 2.5 };
    expect(lineOfSight(w, e.pos, visible)).toBe(true);
    w.player.pos = { ...visible };
    run(w, 1);
    expect(e.state).toBe('alerted');
    expect(e.angle).toBeCloseTo(Math.atan2(visible.y - e.pos.y, visible.x - e.pos.x), 12);
    expect(e.lastSeen).toEqual(visible);
  });
});

describe('enemy run speed (AI stage A Task 2)', () => {
  // A hall 28 tiles long: a guard 17 tiles from the player sees it (range 20) but is out of ENEMY_ATTACK_RANGE.
  const LONG = ['#'.repeat(30), `#${'.'.repeat(28)}#`, `#${'.'.repeat(28)}#`, `#${'.'.repeat(28)}#`, '#'.repeat(30)];
  // A hall with an alarm switch in its east wall at (11,3) (front tile (10,3)) and a sealed pocket at (1,5).
  const SWITCH_HALL = [
    '############',
    '#..........#',
    '#..........#',
    '#..........A',
    '############',
    '#.##########',
    '############',
  ];

  /** Runs `n` ticks and returns the longest move enemy `i` made in one tick; `state` must hold on every tick. */
  function longestStep(w: World, i: number, n: number, state: string): number {
    const e = w.enemies[i]!;
    let best = 0;
    for (let t = 0; t < n; t++) {
      const from = { ...e.pos };
      run(w, 1);
      expect(e.state).toBe(state);
      best = Math.max(best, Math.hypot(e.pos.x - from.x, e.pos.y - from.y));
    }
    return best;
  }

  it('runs at 2.6 tiles/s for guards and soldiers; dogs and the boss keep their speed', () => {
    expect(ENEMY_RUN_SPEED).toEqual({ guard: 2.6, soldier: 2.6 });
    expect(ENEMY_SPEED).toEqual({ guard: 1.6, soldier: 1.6, boss: 1.4, dog: 4.5 });
  });

  it('a guard in chase moves 2.6/60 a tick in an open hall', () => {
    const w = mk(LONG, [{ type: 'enemy', kind: 'guard', x: 18.5, y: 2.5, facing: 'W' }], { x: 1, y: 2 });
    untilState(w, 'chase');
    expect(longestStep(w, 0, 60, 'chase')).toBeCloseTo(2.6 / 60, 12);
  });

  it('a guard on patrol moves 1.6/60 a tick', () => {
    // The player is sealed into a pocket below the patrol room, out of sight.
    const grid = ['##########', '#........#', '#........#', '##########', '#.########', '##########'];
    const w = mk(
      grid,
      [{ type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'E', patrol: [{ x: 7.5, y: 1.5 }, { x: 2.5, y: 1.5 }] }],
      { x: 1, y: 4 },
    );
    expect(longestStep(w, 0, 120, 'patrol')).toBeCloseTo(1.6 / 60, 12);
  });

  it('a soldier running for the alarm moves 2.6/60 a tick', () => {
    const w = mk(SWITCH_HALL, [{ type: 'enemy', kind: 'soldier', x: 2.5, y: 2.5, facing: 'W' }], { x: 1, y: 5 });
    const e = w.enemies[0]!;
    // Alerted, with a reaction that ends on the next tick: it then runs for the switch (about 8 tiles away).
    e.state = 'alerted';
    e.stateTime = 1;
    e.reaction = 0.5;
    e.lastSeen = { ...w.player.pos };
    run(w, 1);
    expect(e.state).toBe('runToAlarm');
    expect(longestStep(w, 0, 60, 'runToAlarm')).toBeCloseTo(2.6 / 60, 12);
  });

  it('a guard in search under a fallBack order moves 2.6/60 a tick', () => {
    // A lone guard falls back to its post (2,2) from 8 tiles east; the player is sealed away, so it never sees it.
    const grid = ['############', '#..........#', '#..........#', '#..........#', '############', '#.##########', '############'];
    const w = mk(grid, [{ type: 'enemy', kind: 'guard', x: 2.5, y: 2.5, facing: 'W' }], { x: 1, y: 5 });
    const e = w.enemies[0]!;
    e.pos = { x: 10.5, y: 2.5 };
    e.state = 'search';
    e.stateTime = 0;
    e.lastSeen = { x: 10.5, y: 1.5 };
    e.order = { kind: 'fallBack', aggression: 1, until: 1e9 };
    expect(longestStep(w, 0, 60, 'search')).toBeCloseTo(2.6 / 60, 12);
    expect(e.order?.kind).toBe('fallBack');
  });

  it('a dog in chase moves 4.5/60 a tick', () => {
    const w = mk(LONG, [{ type: 'enemy', kind: 'dog', x: 18.5, y: 2.5, facing: 'W' }], { x: 1, y: 2 });
    untilState(w, 'chase');
    expect(longestStep(w, 0, 60, 'chase')).toBeCloseTo(4.5 / 60, 12);
  });

  it('the boss moves 1.4/60 a tick', () => {
    // The player stands in the arena's far corner: the boss activates and closes in without reaching his hold.
    const grid = ['#'.repeat(24), `#${'.'.repeat(22)}#`, `#${'.'.repeat(22)}#`, `#${'.'.repeat(22)}#`, '#'.repeat(24)];
    const level = parseLevel({
      id: 't',
      name: 'T',
      grid,
      objects: [{ type: 'boss', id: 'ratzenhuber', x: 21.5, y: 2.5, facing: 'W', arena: { x0: 1, y0: 1, x1: 22, y1: 3 } }],
      player: { x: 1, y: 2, facing: 'E' },
    });
    const w = createWorld(level, 3, DEFAULT_LOADOUT);
    w.player.god = true;
    const b = w.enemies[0]!;
    let best = 0;
    for (let t = 0; t < 120; t++) {
      const from = { ...b.pos };
      run(w, 1);
      best = Math.max(best, Math.hypot(b.pos.x - from.x, b.pos.y - from.y));
    }
    expect(b.boss!.active).toBe(true);
    expect(best).toBeCloseTo(1.4 / 60, 12);
  });

  it('enemySpeed: run speed only for a guard or soldier in chase, runToAlarm or under an order', () => {
    const w = mk(HALL, [
      { type: 'enemy', kind: 'guard', x: 9.5, y: 1.5, facing: 'E' },
      { type: 'enemy', kind: 'soldier', x: 9.5, y: 3.5, facing: 'E' },
      { type: 'enemy', kind: 'dog', x: 5.5, y: 3.5, facing: 'E' },
    ]);
    const [g, s, d] = [w.enemies[0]!, w.enemies[1]!, w.enemies[2]!];
    for (const e of [g, s]) {
      for (const st of ['chase', 'runToAlarm'] as const) {
        e.state = st;
        expect(enemySpeed(e)).toBe(2.6);
      }
      for (const st of ['stand', 'patrol', 'alerted', 'search', 'return', 'attack', 'pain'] as const) {
        e.state = st;
        delete e.order;
        expect(enemySpeed(e)).toBe(1.6);
        e.order = { kind: 'push', aggression: 1, until: 1e9 };
        expect(enemySpeed(e)).toBe(2.6);
      }
      delete e.order;
    }
    d.state = 'chase';
    expect(enemySpeed(d)).toBe(4.5);
    d.order = { kind: 'push', aggression: 1, until: 1e9 };
    expect(enemySpeed(d)).toBe(4.5);
  });
});
