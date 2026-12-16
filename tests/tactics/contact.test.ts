import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { triggerAlarm } from '../../src/sim/alarm';
import { applyAdvice, squads } from '../../src/sim/ai/tactics';
import { canSee } from '../../src/sim/ai/perception';
import { hashWorld } from '../../src/sim/hash';
import { hearPlayerShots } from '../../src/sim/noise';
import type { Enemy, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { REQUEST_PERIOD_TICKS, TacticsAdvisor } from '../../src/tactics/advisor';
import type { TacticsClient } from '../../src/tactics/client';
import type { DecisionLogEntry } from '../../src/tactics/log';
import { type DecisionRequest, inContact } from '../../src/tactics/state';

// West room x 1..6, a closed door D at (7, 2), a long east room x 8..24. The player stands in the east room; the west
// room's enemies face west, so none of them sees him (the closed door blocks the line of sight anyway).
const GRID = [
  '##########################',
  '#......#.................#',
  'A......D.................#',
  '#......#.................#',
  '##########################',
];
const PLAYER = { x: 12.5, y: 1.5 };

/**
 * Squad 0: an alert pair (ids 0, 1) in the west room. Squad 2: a lone guard in the west room. Squad 3: a lone guard in
 * the east room facing east, away from the player (turn it west and it sees him).
 */
function world(): World {
  const objects: LevelObject[] = [
    { type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'W' },
    { type: 'enemy', kind: 'guard', x: 3.5, y: 1.5, facing: 'W' },
    { type: 'enemy', kind: 'guard', x: 2.5, y: 3.5, facing: 'W' },
    { type: 'enemy', kind: 'guard', x: 20.5, y: 2.5, facing: 'E' },
  ];
  const level = parseLevel({ id: 't', name: 'T', grid: GRID, objects, player: { ...PLAYER, facing: 'W' } });
  const w = createWorld(level, 3, DEFAULT_LOADOUT);
  enemy(w, 0).partner = 1;
  enemy(w, 1).partner = 0;
  return w;
}

const enemy = (w: World, id: number): Enemy => w.enemies.find((e) => e.id === id)!;

/** The world after an alarm: every enemy searches, none sees the player, none has a lastSeen. */
function alarmWorld(): World {
  const w = world();
  triggerAlarm(w);
  w.events.length = 0;
  return w;
}

interface Call {
  req: DecisionRequest;
  resolve(v: unknown): void;
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function connected(log: (e: DecisionLogEntry) => void = () => undefined) {
  const calls: Call[] = [];
  const client: TacticsClient = {
    health: () => Promise.resolve(true),
    decide: (req) => new Promise((resolve) => calls.push({ req, resolve })),
    log: () => Promise.resolve(),
  };
  const a = new TacticsAdvisor(client, log, { setTimer: () => 0, clearTimer: () => undefined });
  a.enable(true);
  await flush();
  a.startLevel(1);
  expect(a.status).toBe('connected');
  // The request carries no squad id; the squad is the one whose members it lists (by tile).
  const squadOfRequest = (w: World, req: DecisionRequest): number => {
    const t = req.state.members[0]!.tile;
    const e = w.enemies.find(
      (x) => x.state !== 'dead' && Math.round(x.pos.x * 10) / 10 === t[0] && Math.round(x.pos.y * 10) / 10 === t[1],
    )!;
    return e.partner === undefined ? e.id : Math.min(e.id, e.partner);
  };
  return { a, calls, squadOfRequest };
}

const answer = {
  answers: {
    order: { probabilities: { hold: 0.2, push: 0.5, fallBack: 0.3 } },
    aggression: { probabilities: { '0': 0.2, '1': 0.5, '2': 0.3 } },
  },
};

describe('inContact (AI-PROMPT Task 6c)', () => {
  it('alarm searchers with no sight and no lastSeen are fighting but not in contact', () => {
    const w = alarmWorld();
    expect(w.enemies.every((e) => e.state === 'search')).toBe(true);
    expect(squads(w)).toEqual([0, 2, 3]);
    for (const s of [0, 2, 3]) expect(inContact(w, s)).toBe(false);
  });

  it('a living member with a lastSeen puts its squad in contact; a dead one does not', () => {
    const w = alarmWorld();
    enemy(w, 1).lastSeen = { x: 9.5, y: 2.5 };
    expect(inContact(w, 0)).toBe(true);
    expect(inContact(w, 2)).toBe(false);
    enemy(w, 1).state = 'dead';
    expect(inContact(w, 0)).toBe(false);
  });

  it('a living member that sees the player puts its squad in contact, a lone enemy too', () => {
    const w = alarmWorld();
    const e = enemy(w, 3);
    expect(canSee(w, e)).toBe(false);
    e.angle = Math.PI;
    expect(canSee(w, e)).toBe(true);
    expect(e.lastSeen).toBeUndefined();
    expect(inContact(w, 3)).toBe(true);
    expect(inContact(w, 0)).toBe(false);
  });

  it('a heard player shot gives a lastSeen and so contact', () => {
    const w = alarmWorld();
    // A shot in the east room: the closed door keeps the noise out of the west room, the east guard hears it.
    w.events.push({ t: 'shot', by: 'player', weapon: 'pistol', pos: { x: 15.5, y: 2.5 } });
    hearPlayerShots(w, 0);
    expect(enemy(w, 3).lastSeen).toEqual({ x: 15.5, y: 2.5 });
    expect(inContact(w, 3)).toBe(true);
    expect(inContact(w, 0)).toBe(false);
    expect(inContact(w, 2)).toBe(false);
  });

  it('an unknown squad id is not in contact, and inContact changes nothing in the world', () => {
    const w = alarmWorld();
    enemy(w, 0).lastSeen = { x: 9.5, y: 2.5 };
    const before = hashWorld(w);
    for (const s of [0, 1, 2, 3, 99]) inContact(w, s);
    expect(inContact(w, 99)).toBe(false);
    expect(hashWorld(w)).toBe(before);
  });
});

describe('TacticsAdvisor asks only squads in contact (AI-PROMPT Task 6c)', () => {
  it('alarm searchers with no lastSeen never ask', async () => {
    const { a, calls } = await connected();
    const w = alarmWorld();
    for (let t = 0; t < 10 * REQUEST_PERIOD_TICKS; t += 7) {
      w.tick = t;
      a.tick(w);
    }
    expect(calls).toHaveLength(0);
  });

  it('a squad that gets a lastSeen or sees the player asks at the next chance', async () => {
    const { a, calls, squadOfRequest } = await connected();
    const w = alarmWorld();
    w.tick = 10;
    a.tick(w);
    expect(calls).toHaveLength(0);
    enemy(w, 2).lastSeen = { x: 9.5, y: 2.5 };
    w.tick = 11;
    a.tick(w);
    expect(calls).toHaveLength(1);
    expect(squadOfRequest(w, calls[0]!.req)).toBe(2);
    calls[0]!.resolve(answer);
    await flush();
    a.take(w);
    // The lone east guard turns to the player: it asks next, while squad 0 still never does.
    enemy(w, 3).angle = Math.PI;
    w.tick = 12;
    a.tick(w);
    expect(calls).toHaveLength(2);
    expect(squadOfRequest(w, calls[1]!.req)).toBe(3);
    expect(calls[1]!.req.state.playerSeenAt).toEqual([12.5, 1.5]);
  });

  it('the usual order holds among squads in contact: never asked first, lowest id', async () => {
    const { a, calls, squadOfRequest } = await connected();
    const w = alarmWorld();
    enemy(w, 0).lastSeen = { x: 9.5, y: 2.5 };
    enemy(w, 2).lastSeen = { x: 9.5, y: 2.5 };
    w.tick = 10;
    a.tick(w);
    calls[0]!.resolve(answer);
    await flush();
    a.take(w);
    a.tick(w);
    calls[1]!.resolve(answer);
    await flush();
    a.take(w);
    expect(calls.map((c) => squadOfRequest(w, c.req))).toEqual([0, 2]);
  });
});

describe('TacticsAdvisor drops advice for a squad that lost contact (AI-PROMPT Task 6c)', () => {
  it('drops it at take time with no rng draw, no orderChosen and no log; other squads are unaffected', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls, squadOfRequest } = await connected((e) => entries.push(e));
    const w = alarmWorld();
    // Squad 0: member 1 heard a shot, member 0 searches without a lastSeen. Squad 2: lone guard with a lastSeen.
    enemy(w, 1).lastSeen = { x: 9.5, y: 2.5 };
    enemy(w, 2).lastSeen = { x: 9.5, y: 2.5 };
    w.tick = 10;
    a.tick(w);
    calls[0]!.resolve(answer);
    await flush();
    a.tick(w);
    calls[1]!.resolve(answer);
    await flush();
    expect(calls.map((c) => squadOfRequest(w, c.req))).toEqual([0, 2]);

    // The member with the lastSeen dies; the searcher left knows nothing. Squad 0 still fights but lost contact.
    enemy(w, 1).state = 'dead';
    expect(squads(w)).toContain(0);
    expect(inContact(w, 0)).toBe(false);
    w.tick = 20;
    const advice = a.take(w);
    expect(advice.map((x) => x.squad)).toEqual([2]);
    expect(entries.map((e) => e.squad)).toEqual([2]);

    // Applying what take handed over draws only for squad 2.
    applyAdvice(w, advice);
    expect(w.events.filter((e) => e.t === 'orderChosen').map((e) => (e as { squad: number }).squad)).toEqual([2]);
  });

  it('a dropped answer changes nothing when applied: rng and world hash stay', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    const w = alarmWorld();
    enemy(w, 1).lastSeen = { x: 9.5, y: 2.5 };
    w.tick = 10;
    a.tick(w);
    expect(calls).toHaveLength(1);
    calls[0]!.resolve(answer);
    await flush();
    enemy(w, 1).state = 'dead';
    w.tick = 20;
    const rngBefore = w.rng.getState();
    const hashBefore = hashWorld(w);
    const advice = a.take(w);
    expect(advice).toEqual([]);
    applyAdvice(w, advice);
    expect(w.rng.getState()).toBe(rngBefore);
    expect(hashWorld(w)).toBe(hashBefore);
    expect(w.events.some((e) => e.t === 'orderChosen')).toBe(false);
    expect(entries).toHaveLength(0);
    // The answer is gone, not kept for later: contact regained does not bring it back.
    enemy(w, 0).lastSeen = { x: 9.5, y: 2.5 };
    expect(a.take(w)).toEqual([]);
  });

  it('a lone enemy that loses contact gets its advice dropped too', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    const w = alarmWorld();
    const e = enemy(w, 3);
    e.angle = Math.PI;
    w.tick = 10;
    a.tick(w);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req.state.playerSeenAt).toBeDefined();
    calls[0]!.resolve(answer);
    await flush();
    // It looks away again before the answer is taken, and has no lastSeen: no contact.
    e.angle = 0;
    expect(e.lastSeen).toBeUndefined();
    expect(inContact(w, 3)).toBe(false);
    const rngBefore = w.rng.getState();
    expect(a.take(w)).toEqual([]);
    expect(w.rng.getState()).toBe(rngBefore);
    expect(entries).toHaveLength(0);
  });

  it('an answer for a squad still in contact is taken as before', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    const w = alarmWorld();
    enemy(w, 0).lastSeen = { x: 9.5, y: 2.5 };
    w.tick = 10;
    a.tick(w);
    calls[0]!.resolve(answer);
    await flush();
    // Member 1 (no lastSeen) dies; member 0 still has one.
    enemy(w, 1).state = 'dead';
    w.tick = 20;
    expect(a.take(w)).toEqual([{ squad: 0, order: { hold: 0.2, push: 0.5, fallBack: 0.3 }, aggression: [0.2, 0.5, 0.3] }]);
    expect(entries.map((x) => x.squad)).toEqual([0]);
  });
});
