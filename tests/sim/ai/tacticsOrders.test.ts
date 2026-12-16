import { describe, expect, it } from 'vitest';
import { DT } from '../../../src/core/fixedStep';
import { angleTo, normAngle } from '../../../src/core/math';
import type { Vec2 } from '../../../src/core/math';
import { createRng } from '../../../src/core/rng';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { triggerAlarm } from '../../../src/sim/alarm';
import { damageEnemy } from '../../../src/sim/ai/combat';
import { setState, startChase } from '../../../src/sim/ai/state';
import { applyAdvice } from '../../../src/sim/ai/tactics';
import { hashWorld } from '../../../src/sim/hash';
import { AGGR_HOLD, CHASE_HOLD_DIST, ORDER_TTL, SEARCH_TIME } from '../../../src/sim/tuning';
import type { Aggression, AiState, Enemy, OrderId, SimEvent, World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../../src/sim/world';

// An open hall, three rows high.
const HALL = ['################', '#..............#', '#..............#', '#..............#', '################'];
// The same hall with a sealed two-tile pocket below it.
const POCKET_HALL = [...HALL, '#..#############', '################'];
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

function mk(grid: string[], objects: LevelObject[], player: Vec2, seed = 5): World {
  const level = parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'W' } });
  const w = createWorld(level, seed, DEFAULT_LOADOUT);
  w.player.god = true;
  return w;
}

const guard = (x: number, y: number, facing: 'N' | 'E' | 'S' | 'W' = 'E'): LevelObject => ({ type: 'enemy', kind: 'guard', x, y, facing });
const enemy = (w: World, id: number): Enemy => w.enemies.find((e) => e.id === id)!;
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const tileOf = (p: Vec2): [number, number] => [Math.floor(p.x), Math.floor(p.y)];

/** Puts `e` in chase with the player as `lastSeen`; a huge cooldown keeps it from shooting unless the test wants it. */
function fight(w: World, e: Enemy, cooldown = 1e9): void {
  startChase(e);
  e.lastSeen = { ...w.player.pos };
  e.cooldown = cooldown;
}

function give(e: Enemy, kind: OrderId, aggression: Aggression = 1, until = 1e9): void {
  e.order = { kind, aggression, until };
}

function run(w: World, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, IDLE);
    out.push(...takeEvents(w));
  }
  return out;
}

describe('tactical orders in the FSM (Task 3a)', () => {
  it('push holds closer when reckless', () => {
    // A lone guard chases a visible, idle player from 11 tiles away; it stops once within its hold distance.
    const held = (order?: Aggression): number => {
      const w = mk(HALL, [guard(2.5, 2.5)], { x: 13.5, y: 2.5 });
      const g = w.enemies[0]!;
      fight(w, g);
      if (order !== undefined) give(g, 'push', order);
      run(w, 600);
      expect(g.state).toBe('chase');
      return dist(g.pos, w.player.pos);
    };
    const vanilla = held();
    const step = 0.1; // a guard moves about 0.027 tiles a tick
    expect(vanilla).toBeLessThanOrEqual(CHASE_HOLD_DIST);
    expect(vanilla).toBeGreaterThan(CHASE_HOLD_DIST - step);
    // Normal aggression holds exactly where vanilla holds.
    expect(held(1)).toBe(vanilla);
    const reckless = held(2);
    expect(reckless).toBeLessThanOrEqual(CHASE_HOLD_DIST * AGGR_HOLD[2]);
    expect(reckless).toBeGreaterThan(CHASE_HOLD_DIST * AGGR_HOLD[2] - step);
    const cautious = held(0);
    expect(cautious).toBeLessThanOrEqual(CHASE_HOLD_DIST * AGGR_HOLD[0]);
    expect(cautious).toBeGreaterThan(CHASE_HOLD_DIST * AGGR_HOLD[0] - step);
  });

  it('push walks to lastSeen in a search with the alarm off', () => {
    // The player is sealed in the pocket, so the search never sees it; vanilla would turn in place.
    const w = mk(POCKET_HALL, [guard(2.5, 2.5, 'W')], { x: 1.5, y: 5.5 });
    const g = w.enemies[0]!;
    setState(g, 'search');
    g.lastSeen = { x: 8.5, y: 1.5 };
    give(g, 'push', 1);
    let ticks = 0;
    while (ticks < 300 && tileOf(g.pos).join() !== '8,1') {
      run(w, 1);
      ticks++;
    }
    expect(tileOf(g.pos)).toEqual([8, 1]);
    expect(g.state).toBe('search');
  });

  it('fallBack walks to the partner', () => {
    // Guard 0 stands with its back to the player; guard 1, its partner, chases from 6 tiles east of it.
    const w = mk(HALL, [guard(2.5, 2.5, 'W'), guard(8.5, 2.5)], { x: 14.5, y: 2.5 });
    const [b, a] = [w.enemies[0]!, w.enemies[1]!];
    a.partner = b.id;
    b.partner = a.id;
    fight(w, a);
    give(a, 'fallBack', 2);
    run(w, 300);
    // The tile beside the partner nearest to the guard is east of it; there it stands facing where it saw the player.
    expect(tileOf(a.pos)).toEqual([3, 2]);
    expect(a.state).toBe('chase');
    expect(a.order?.kind).toBe('fallBack');
    expect(a.order?.target).toEqual({ x: 3.5, y: 2.5 });
    expect(Math.abs(normAngle(a.angle - angleTo(a.pos, a.lastSeen!)))).toBeLessThan(1e-9);
    expect(b.pos).toEqual({ x: 2.5, y: 2.5 });
  });

  it('fallBack retreats even with the player close and in sight', () => {
    // Guard 1 is 2 tiles from the visible player, inside the cautious hold distance; its cooldown is not ready.
    const make = (): World => {
      const w = mk(HALL, [guard(2.5, 2.5, 'W'), guard(11.5, 2.5)], { x: 13.5, y: 2.5 });
      const [b, a] = [w.enemies[0]!, w.enemies[1]!];
      a.partner = b.id;
      b.partner = a.id;
      fight(w, a);
      return w;
    };
    const plain = make();
    const ordered = make();
    const a = ordered.enemies[1]!;
    give(a, 'fallBack');
    const target = { x: 3.5, y: 2.5 };
    const before = dist(a.pos, target);
    run(plain, 30);
    run(ordered, 30);
    expect(a.order?.kind).toBe('fallBack');
    expect(dist(a.pos, target)).toBeLessThan(before - 0.5);
    expect(a.pos).not.toEqual(plain.enemies[1]!.pos);
  });

  it('fallBack without a living partner walks to the post', () => {
    const w = mk(HALL, [guard(2.5, 2.5, 'W'), guard(8.5, 2.5)], { x: 14.5, y: 2.5 });
    const [b, a] = [w.enemies[0]!, w.enemies[1]!];
    a.partner = b.id;
    b.partner = a.id;
    damageEnemy(w, b.id, 1000);
    a.pos = { x: 11.5, y: 2.5 }; // 3 tiles from the player: beyond the cautious hold distance
    fight(w, a);
    give(a, 'fallBack');
    run(w, 300);
    expect(tileOf(a.pos)).toEqual([8, 2]);
    expect(a.order?.target).toEqual({ x: 8.5, y: 2.5 });
  });

  it('raiseAlarm sends exactly one runner', () => {
    // Partners 0 and 1 chase towards (2,2) with the player sealed away; guard 1 is nearer the switch.
    const w = mk(SWITCH_HALL, [guard(7.5, 2.5), guard(8.5, 2.5)], { x: 1.5, y: 5.5 }, 9);
    const [g0, g1] = [w.enemies[0]!, w.enemies[1]!];
    expect(g0.partner).toBe(g1.id);
    for (const g of [g0, g1]) {
      fight(w, g);
      g.lastSeen = { x: 2.5, y: 2.5 };
      give(g, 'raiseAlarm');
    }
    run(w, 1);
    expect(w.enemies.map((e) => e.state)).toEqual(['chase', 'runToAlarm']);
    expect(w.enemies.every((e) => e.order === undefined)).toBe(true);
    let alarms = 0;
    for (let i = 0; i < 300; i++) {
      alarms += run(w, 1).filter((e) => e.t === 'alarm').length;
      expect(w.enemies.filter((e) => e.state === 'runToAlarm').length).toBeLessThanOrEqual(1);
    }
    expect(alarms).toBe(1);
  });

  it('raiseAlarm with the alarm already on changes nothing but the order', () => {
    const w = mk(SWITCH_HALL, [guard(7.5, 2.5), guard(8.5, 2.5)], { x: 1.5, y: 5.5 }, 9);
    triggerAlarm(w);
    for (const g of w.enemies) {
      fight(w, g);
      give(g, 'raiseAlarm');
    }
    run(w, 1);
    expect(w.enemies.some((e) => e.state === 'runToAlarm')).toBe(false);
    expect(w.enemies.every((e) => e.order === undefined)).toBe(true);
  });

  it('a visible player with a ready cooldown is shot at despite any order', () => {
    const kinds: OrderId[] = ['push', 'flank', 'ambush', 'fallBack', 'raiseAlarm'];
    for (const kind of kinds) {
      for (const aggression of [0, 1, 2] as const) {
        // The guard sees the player 5 tiles east; a switch is in reach, so raiseAlarm could send it running.
        const w = mk(SWITCH_HALL, [guard(4.5, 3.5)], { x: 9.5, y: 3.5 });
        const g = w.enemies[0]!;
        fight(w, g, 0);
        give(g, kind, aggression);
        run(w, 1);
        expect(g.state, `${kind}/${aggression}`).toBe('attack');
        expect(g.order?.kind, `${kind}/${aggression}`).toBe(kind);
        const shots = run(w, 30).filter((e) => e.t === 'shot' && e.by === g.id);
        expect(shots.length, `${kind}/${aggression}`).toBe(1);
      }
    }
  });

  it('an unreachable order target falls back to vanilla chase, not a freeze', () => {
    // The partner is sealed in the pocket below: no tile beside it can be reached.
    const make = (): World => {
      const w = mk(POCKET_HALL, [guard(1.5, 5.5, 'S'), guard(4.5, 1.5)], { x: 14.5, y: 1.5 });
      const [b, a] = [w.enemies[0]!, w.enemies[1]!];
      a.partner = b.id;
      b.partner = a.id;
      fight(w, a);
      return w;
    };
    const plain = make();
    const ordered = make();
    const a = ordered.enemies[1]!;
    give(a, 'fallBack');
    run(plain, 1);
    run(ordered, 1);
    expect(a.order).toBeUndefined();
    expect(a.pos.x).toBeGreaterThan(4.5);
    expect(a.pos).toEqual(plain.enemies[1]!.pos);
    run(plain, 60);
    run(ordered, 60);
    expect(a.pos).toEqual(plain.enemies[1]!.pos);
  });

  it('orders expire after ORDER_TTL', () => {
    const w = mk(HALL, [guard(2.5, 2.5)], { x: 13.5, y: 2.5 });
    const g = w.enemies[0]!;
    fight(w, g);
    const until = w.tick + Math.round(ORDER_TTL / DT);
    step(w, { ...IDLE, tactics: [{ squad: g.id, order: { push: 1 }, aggression: [0, 0, 1] }] });
    expect(g.order).toEqual({ kind: 'push', aggression: 2, until });
    while (w.tick < until) run(w, 1);
    expect(g.state).toBe('chase');
    expect(g.order?.kind).toBe('push');
    run(w, 1);
    expect(g.order).toBeUndefined();
    expect('order' in g).toBe(false);
  });

  it('setState clears the order outside the fighting states', () => {
    const w = mk(HALL, [guard(2.5, 2.5)], { x: 13.5, y: 2.5 });
    const g = w.enemies[0]!;
    const fightingStates: AiState[] = ['alerted', 'chase', 'search', 'attack', 'pain'];
    for (const s of fightingStates) {
      give(g, 'push');
      setState(g, s);
      expect(g.order?.kind, s).toBe('push');
    }
    for (const s of ['stand', 'patrol', 'return', 'runToAlarm', 'dead'] as AiState[]) {
      give(g, 'push');
      setState(g, s);
      expect('order' in g, s).toBe(false);
    }
    // Death through damage.
    fight(w, g);
    give(g, 'fallBack');
    damageEnemy(w, g.id, 1000);
    expect(g.state).toBe('dead');
    expect('order' in g).toBe(false);
  });

  // Replaced in Task 3b: until then flank and ambush were ignored and kept. Now a flank walks to its own spot (no
  // longer the vanilla chase) and an ambush with no door in the hall is dropped at once (vanilla). Details in
  // tacticsFlankAmbush.test.ts.
  it('flank and ambush are carried out from Task 3b', () => {
    const make = (): World => {
      const w = mk(POCKET_HALL, [guard(2.5, 2.5)], { x: 13.5, y: 2.5 });
      fight(w, w.enemies[0]!);
      return w;
    };
    const plain = make();
    run(plain, 400);
    const flank = make();
    const f = flank.enemies[0]!;
    give(f, 'flank', 2);
    run(flank, 400);
    expect(f.order?.kind).toBe('flank');
    expect(f.order?.target).toBeDefined();
    expect(f.pos).not.toEqual(plain.enemies[0]!.pos);
    const ambush = make();
    const a = ambush.enemies[0]!;
    give(a, 'ambush', 2);
    run(ambush, 400);
    expect(a.order).toBeUndefined();
    expect(a.pos).toEqual(plain.enemies[0]!.pos);
    expect(a.state).toBe(plain.enemies[0]!.state);
  });

  it('hold leaves vanilla behaviour', () => {
    const make = (): World => {
      const w = mk(HALL, [guard(2.5, 2.5), guard(3.5, 2.5)], { x: 13.5, y: 2.5 });
      for (const g of w.enemies) fight(w, g, 0);
      return w;
    };
    const plain = make();
    const held = make();
    for (const g of held.enemies) give(g, 'push', 2);
    applyAdvice(held, [{ squad: 0, order: { hold: 1 }, aggression: [0, 1, 0] }]);
    takeEvents(held);
    expect(held.enemies.every((e) => e.order === undefined)).toBe(true);
    // Same rng position as the advice left it, so only the order could make a difference.
    plain.rng = createRng(held.rng.getState());
    run(plain, 300);
    run(held, 300);
    expect(hashWorld(held)).toBe(hashWorld(plain));
  });
});

describe('fallBack: one rally point per squad', () => {
  // A long open hall, three rows high (x 1..18).
  const LONG_HALL = ['####################', ...Array.from({ length: 3 }, () => '#..................#'), '####################'];

  it('both members falling back meet, and neither moves towards lastSeen', () => {
    // The pair chases a visible, idle player at x 17.5: A 5 tiles from it, B 15. Both get fallBack.
    const w = mk(LONG_HALL, [guard(12.5, 2.5, 'E'), guard(2.5, 2.5, 'E')], { x: 17.5, y: 2.5 });
    const [a, b] = [w.enemies[0]!, w.enemies[1]!];
    a.partner = b.id;
    b.partner = a.id;
    for (const g of [a, b]) {
      fight(w, g);
      give(g, 'fallBack');
    }
    const seen = { ...w.player.pos };
    const start = [dist(a.pos, seen), dist(b.pos, seen)];
    const nearest = [...start];
    for (let i = 0; i < 600; i++) {
      run(w, 1);
      nearest[0] = Math.min(nearest[0]!, dist(a.pos, seen));
      nearest[1] = Math.min(nearest[1]!, dist(b.pos, seen));
    }
    expect(a.order?.kind).toBe('fallBack');
    expect(b.order?.kind).toBe('fallBack');
    // B, the one farther from the threat, holds; A walks beside it.
    expect(b.order?.target).toEqual({ x: 2.5, y: 2.5 });
    expect(dist(a.pos, b.pos)).toBeLessThanOrEqual(1.5);
    expect(nearest[0]).toBeGreaterThanOrEqual(start[0]! - 1e-9);
    expect(nearest[1]).toBeGreaterThanOrEqual(start[1]! - 1e-9);
  });

  it('the member farther from the threat holds also when it is the lower id', () => {
    const w = mk(LONG_HALL, [guard(2.5, 2.5, 'E'), guard(12.5, 2.5, 'E')], { x: 17.5, y: 2.5 });
    const [b, a] = [w.enemies[0]!, w.enemies[1]!];
    a.partner = b.id;
    b.partner = a.id;
    for (const g of [a, b]) {
      fight(w, g);
      give(g, 'fallBack');
    }
    run(w, 600);
    expect(b.order?.target).toEqual({ x: 2.5, y: 2.5 });
    expect(b.pos).toEqual({ x: 2.5, y: 2.5 });
    expect(a.order?.target).toEqual({ x: 3.5, y: 2.5 });
    expect(tileOf(a.pos)).toEqual([3, 2]);
  });

  it('the spot beside the partner is never the lastSeen tile', () => {
    // B (the partner, farther from lastSeen) at (5,2); A 0.7 east of lastSeen (6,2), which is the side nearest A.
    const w = mk(HALL, [guard(5.5, 2.5, 'W'), guard(7.2, 2.5, 'W')], { x: 13.5, y: 1.5 });
    const [b, a] = [w.enemies[0]!, w.enemies[1]!];
    a.partner = b.id;
    b.partner = a.id;
    fight(w, a);
    a.lastSeen = { x: 6.5, y: 2.5 };
    give(a, 'fallBack');
    run(w, 1);
    // Of the other sides, S and N tie on distance; S comes first.
    expect(a.order?.target).toEqual({ x: 5.5, y: 3.5 });
  });
});

describe('push in a search keeps the search timer for after the order', () => {
  // A long hall (x 1..18) with the player sealed in a pocket below it, so the search never sees him.
  const LONG_POCKET = [
    '####################',
    ...Array.from({ length: 3 }, () => '#..................#'),
    '####################',
    '#..#################',
    '####################',
  ];
  const SEARCH_TICKS = Math.round(SEARCH_TIME / DT);

  /** Ticks the guard stays in search after `done(g)` first holds; the push order lasts `ttlSec`. */
  function searchAfter(
    lastSeen: Vec2,
    done: (g: Enemy) => boolean,
    ttlSec: number = ORDER_TTL,
  ): { ticks: number; at: [number, number] } {
    const w = mk(LONG_POCKET, [guard(2.5, 2.5, 'W')], { x: 1.5, y: 5.5 });
    const g = w.enemies[0]!;
    setState(g, 'search');
    g.lastSeen = { ...lastSeen };
    give(g, 'push', 1, w.tick + Math.round(ttlSec / DT));
    let guardTicks = 0;
    while (!done(g) && guardTicks++ < 2000) run(w, 1);
    expect(g.state).toBe('search');
    const at = tileOf(g.pos);
    let ticks = 0;
    while (g.state === 'search' && ticks < 2000) {
      run(w, 1);
      ticks++;
    }
    expect(g.state).toBe('stand');
    return { ticks, at };
  }

  it('when the order expires mid-walk', () => {
    // A guard under an order runs, so with ORDER_TTL it would arrive at x 17 before the order expired; a 3 s order
    // ends mid-walk at about tile 10.
    const { ticks, at } = searchAfter({ x: 17.5, y: 2.5 }, (g) => g.order === undefined, 3);
    expect(at[0]).toBeGreaterThan(5);
    expect(at[0]).toBeLessThan(17);
    expect(ticks).toBeGreaterThanOrEqual(SEARCH_TICKS - 1);
  });

  it('when the walk arrives', () => {
    const { ticks, at } = searchAfter({ x: 7.5, y: 2.5 }, (g) => tileOf(g.pos)[0] === 7 && g.path.length === 0);
    expect(at).toEqual([7, 2]);
    expect(ticks).toBeGreaterThanOrEqual(SEARCH_TICKS - 1);
  });
});

describe('raiseAlarm and the one-runner rule', () => {
  it('raiseAlarm while another enemy already runs for the switch makes no second runner', () => {
    // Guard 0 already runs for the switch from the far west end; guard 1, near the switch, chases with raiseAlarm.
    const w = mk(SWITCH_HALL, [guard(2.5, 1.5, 'E'), guard(8.5, 3.5, 'W')], { x: 1.5, y: 5.5 }, 9);
    const [runner, raiser] = [w.enemies[0]!, w.enemies[1]!];
    setState(runner, 'runToAlarm');
    runner.runTo = { x: 10.5, y: 3.5 };
    fight(w, raiser);
    raiser.lastSeen = { x: 2.5, y: 2.5 };
    give(raiser, 'raiseAlarm');
    expect(w.alarm.active).toBe(false);
    run(w, 1);
    expect(runner.state).toBe('runToAlarm');
    expect(raiser.state).toBe('chase');
    expect(raiser.order).toBeUndefined();
    let alarms = 0;
    for (let i = 0; i < 600; i++) {
      alarms += run(w, 1).filter((e) => e.t === 'alarm').length;
      expect(w.enemies.filter((e) => e.state === 'runToAlarm').length).toBeLessThanOrEqual(1);
      expect(raiser.state).not.toBe('runToAlarm');
    }
    // The first runner got there.
    expect(alarms).toBe(1);
  });
});
