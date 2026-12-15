import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { ORDER_IDS } from '../../src/sim/ai/tactics';
import { hashWorld } from '../../src/sim/hash';
import type { Enemy, OrderId, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { TacticsAdvisor } from '../../src/tactics/advisor';
import type { TacticsClient } from '../../src/tactics/client';
import type { DecisionLogEntry } from '../../src/tactics/log';
import { PROMPTS, type PromptVersion } from '../../src/tactics/prompts';
import { type DecisionRequest, buildRequest, feasibleOrders } from '../../src/tactics/state';

// West room x 1..6 with an alarm switch A in its west wall (front tile (1, 2)) and a door D at (7, 2) to a long east
// room x 8..24. Squads in the west room are a few steps from both; at the east end they are more than 12 BFS steps
// from the switch's front tile and more than 8 from the door.
const GRID = [
  '##########################',
  '#......#.................#',
  'A......D.................#',
  '#......#.................#',
  '##########################',
];
const WEST: [number, number] = [2.5, 2.5];
const WEST_2: [number, number] = [3.5, 2.5];
const EAST: [number, number] = [23.5, 2.5];
const EAST_2: [number, number] = [22.5, 2.5];

type Kind = 'guard' | 'soldier' | 'dog';

/** A world whose enemies are one alert pair (ids 0 and 1), both in chase. */
function pairWorld(
  a: { kind: Kind; at: [number, number] },
  b: { kind: Kind; at: [number, number] },
  grid: string[] = GRID,
): World {
  const objects: LevelObject[] = [a, b].map(
    (m): LevelObject => ({ type: 'enemy', kind: m.kind, x: m.at[0], y: m.at[1], facing: 'E' }),
  );
  const level = parseLevel({ id: 't', name: 'T', grid, objects, player: { x: 12.5, y: 1.5, facing: 'W' } });
  const w = createWorld(level, 3, DEFAULT_LOADOUT);
  const [e0, e1] = [enemy(w, 0), enemy(w, 1)];
  e0.partner = 1;
  e1.partner = 0;
  for (const e of w.enemies) { e.state = 'chase'; e.lastSeen = { x: w.player.pos.x, y: w.player.pos.y }; }
  return w;
}

const enemy = (w: World, id: number): Enemy => w.enemies.find((e) => e.id === id)!;
const criteriaOf = (req: DecisionRequest): string[] => Object.keys(req.questions.order.criteria);
const ALWAYS: OrderId[] = ['hold', 'push', 'flank', 'fallBack'];

describe('feasible orders (AI-PROMPT Task 6b)', () => {
  it('a squad of dogs never gets raiseAlarm, in feasibleOrders or in the request criteria', () => {
    const w = pairWorld({ kind: 'dog', at: WEST }, { kind: 'dog', at: WEST_2 });
    expect(feasibleOrders(w, 0)).toEqual(['hold', 'push', 'flank', 'ambush', 'fallBack']);
    expect(criteriaOf(buildRequest(w, 0))).toEqual(['hold', 'push', 'flank', 'ambush', 'fallBack']);
    // The request's own switch distance is unchanged: it still reports the nearest member, dogs included.
    expect(buildRequest(w, 0).state.alarmSwitchSteps).toBe(1);
  });

  it('a guard and a dog near the switch get every order, in ORDER_IDS order', () => {
    const w = pairWorld({ kind: 'guard', at: WEST }, { kind: 'dog', at: WEST_2 });
    expect(feasibleOrders(w, 0)).toEqual([...ORDER_IDS]);
    expect(criteriaOf(buildRequest(w, 0))).toEqual([...ORDER_IDS]);
  });

  it('a soldier counts like a guard', () => {
    const w = pairWorld({ kind: 'dog', at: WEST }, { kind: 'soldier', at: WEST_2 });
    expect(feasibleOrders(w, 0)).toContain('raiseAlarm');
  });

  it('only a living guard or soldier counts, and only by its own distance to the switch', () => {
    // The dog is next to the switch, the guard is far from it: no runner can make it.
    const far = pairWorld({ kind: 'guard', at: EAST }, { kind: 'dog', at: WEST });
    expect(feasibleOrders(far, 0)).not.toContain('raiseAlarm');
    // The guard near the switch is dead: only the dog is left.
    const dead = pairWorld({ kind: 'guard', at: WEST }, { kind: 'dog', at: WEST_2 });
    enemy(dead, 0).state = 'dead';
    expect(feasibleOrders(dead, 0)).not.toContain('raiseAlarm');
    expect(criteriaOf(buildRequest(dead, 0))).not.toContain('raiseAlarm');
  });

  it('no raiseAlarm while the alarm is on', () => {
    const w = pairWorld({ kind: 'guard', at: WEST }, { kind: 'soldier', at: WEST_2 });
    w.alarm.active = true;
    expect(feasibleOrders(w, 0)).toEqual(['hold', 'push', 'flank', 'ambush', 'fallBack']);
    expect(criteriaOf(buildRequest(w, 0))).not.toContain('raiseAlarm');
  });

  it('no ambush without a door within 8 steps of a living member', () => {
    const w = pairWorld({ kind: 'guard', at: EAST }, { kind: 'guard', at: EAST_2 });
    expect(buildRequest(w, 0).state.doorsWithin8).toBe(0);
    expect(feasibleOrders(w, 0)).toEqual(ALWAYS);
    expect(criteriaOf(buildRequest(w, 0))).toEqual(ALWAYS);
  });

  it('a squad with no living member gets only the orders that are always feasible', () => {
    const w = pairWorld({ kind: 'guard', at: WEST }, { kind: 'guard', at: WEST_2 });
    for (const e of w.enemies) e.state = 'dead';
    expect(feasibleOrders(w, 0)).toEqual(ALWAYS);
    expect(feasibleOrders(w, 99)).toEqual(ALWAYS);
  });

  it('every prompt version gets the same subset, each in its own words; v1 itself keeps all six', () => {
    const vT: PromptVersion = {
      id: 'vT',
      situation: () => 'test',
      questions: {
        order: {
          type: 'choice',
          instructions: 'Test order.',
          criteria: {
            hold: 'H.',
            push: 'P.',
            flank: 'F.',
            ambush: 'A.',
            fallBack: 'B.',
            raiseAlarm: 'R.',
          },
        },
        aggression: PROMPTS.v1.questions.aggression,
      },
    };
    const w = pairWorld({ kind: 'dog', at: WEST }, { kind: 'dog', at: WEST_2 });
    const v1 = buildRequest(w, 0, PROMPTS.v1);
    const t = buildRequest(w, 0, vT);
    expect(criteriaOf(t)).toEqual(criteriaOf(v1));
    expect(criteriaOf(v1)).toEqual(feasibleOrders(w, 0));
    const c1 = v1.questions.order.criteria as Record<string, string>;
    const cT = t.questions.order.criteria as Record<string, string>;
    expect(c1['hold']).toBe((PROMPTS.v1.questions.order.criteria as Record<string, string>)['hold']);
    expect(cT['hold']).toBe('H.');
    expect(v1.questions.order.instructions).toBe(PROMPTS.v1.questions.order.instructions);
    expect(t.questions.order.instructions).toBe('Test order.');
    expect(v1.questions.aggression).toBe(PROMPTS.v1.questions.aggression);
    // Filtering never touches the version's own texts.
    expect(Object.keys(PROMPTS.v1.questions.order.criteria)).toEqual([...ORDER_IDS]);
    expect(Object.keys(vT.questions.order.criteria)).toEqual([...ORDER_IDS]);
  });
});

// An open room 14 x 8 with an alarm switch A in its west wall at (0, 1), front tile (1, 1). From tile (1 + dx, 1 + dy)
// the 4-neighbour BFS needs dx + dy steps, the sim's 8-direction route (alarmRoute) only dy·√2 + (dx − dy).
const ROOM = [
  '################',
  'A..............#',
  '#..............#',
  '#..............#',
  '#..............#',
  '#..............#',
  '#..............#',
  '#..............#',
  '#..............#',
  '################',
];

/** A world from `grid` whose enemies are lone, all in chase. */
function loneWorld(grid: string[], members: { kind: Kind; at: [number, number] }[]): World {
  const objects: LevelObject[] = members.map(
    (m): LevelObject => ({ type: 'enemy', kind: m.kind, x: m.at[0], y: m.at[1], facing: 'E' }),
  );
  const level = parseLevel({ id: 't', name: 'T', grid, objects, player: { x: 14.5, y: 8.5, facing: 'W' } });
  const w = createWorld(level, 3, DEFAULT_LOADOUT);
  for (const e of w.enemies) e.state = 'chase';
  return w;
}

describe('raiseAlarm feasibility matches the sim (alarmRoute, runner slot)', () => {
  it('a guard with a route of at most 12 gets raiseAlarm even when the 4-neighbour BFS needs more than 12 steps', () => {
    // Tile (10, 7): BFS 9 + 6 = 15 steps, route 6·√2 + 3 ≈ 11.49.
    const w = loneWorld(ROOM, [{ kind: 'guard', at: [10.5, 7.5] }]);
    expect(feasibleOrders(w, 0)).toContain('raiseAlarm');
    expect(criteriaOf(buildRequest(w, 0))).toContain('raiseAlarm');
    // The request's own field still reports BFS steps.
    expect(buildRequest(w, 0).state.alarmSwitchSteps).toBe(15);
  });

  it('a guard whose route is longer than 12 does not get raiseAlarm', () => {
    // Tile (11, 7): route 6·√2 + 4 ≈ 12.49, straight line ≈ 11.66.
    const w = loneWorld(ROOM, [{ kind: 'guard', at: [11.5, 7.5] }]);
    expect(feasibleOrders(w, 0)).not.toContain('raiseAlarm');
    expect(criteriaOf(buildRequest(w, 0))).not.toContain('raiseAlarm');
  });

  it('an active runner anywhere removes raiseAlarm; pain counts only while it keeps its run', () => {
    const w = loneWorld(ROOM, [
      { kind: 'guard', at: [3.5, 2.5] },
      { kind: 'guard', at: [12.5, 8.5] },
    ]);
    expect(feasibleOrders(w, 0)).toContain('raiseAlarm');
    const other = enemy(w, 1);
    other.state = 'runToAlarm';
    expect(feasibleOrders(w, 0)).not.toContain('raiseAlarm');
    other.state = 'pain';
    other.runTo = { x: 1.5, y: 1.5 };
    expect(feasibleOrders(w, 0)).not.toContain('raiseAlarm');
    delete other.runTo;
    expect(feasibleOrders(w, 0)).toContain('raiseAlarm');
  });

  it('feasibleOrders changes nothing in the world', () => {
    const w = loneWorld(ROOM, [
      { kind: 'guard', at: [10.5, 7.5] },
      { kind: 'dog', at: [5.5, 5.5] },
    ]);
    const before = hashWorld(w);
    for (const squad of [0, 1, 99]) feasibleOrders(w, squad);
    expect(hashWorld(w)).toBe(before);
  });
});

describe('ambush feasibility counts only unlocked doors (as ambushSpot)', () => {
  it('an open locked door alone counts in doorsWithin8 but gives no ambush', () => {
    const grid = GRID.map((row) => row.replace('D', 'B'));
    const w = pairWorld({ kind: 'guard', at: WEST }, { kind: 'guard', at: WEST_2 }, grid);
    // Fully open, so the squad BFS passes it and the request counts it.
    const door = w.doors.find((d) => d.lock === 'brass')!;
    door.open = 1;
    door.state = 'open';
    expect(buildRequest(w, 0).state.doorsWithin8).toBe(1);
    expect(feasibleOrders(w, 0)).not.toContain('ambush');
    expect(criteriaOf(buildRequest(w, 0))).not.toContain('ambush');
  });
});

// --- advisor: the take-time filter ---

interface Call {
  req: DecisionRequest;
  resolve(v: unknown): void;
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function connected(log: (e: DecisionLogEntry) => void) {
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
  return { a, calls };
}

const answerWith = (order: Partial<Record<OrderId, number>>) => ({
  answers: {
    order: { probabilities: order },
    aggression: { probabilities: { '0': 0.2, '1': 0.5, '2': 0.3 } },
  },
});

describe('TacticsAdvisor take filters order weights by feasibleOrders (AI-PROMPT Task 6b)', () => {
  it('drops a raiseAlarm weight for a squad of dogs before the draw, and logs the filtered weights', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    const w = pairWorld({ kind: 'dog', at: WEST }, { kind: 'dog', at: WEST_2 });
    w.tick = 10;
    a.tick(w);
    expect(calls).toHaveLength(1);
    expect(criteriaOf(calls[0]!.req)).not.toContain('raiseAlarm');
    const raw = answerWith({ hold: 0.2, push: 0.3, raiseAlarm: 0.5 });
    calls[0]!.resolve(raw);
    await flush();
    const advice = a.take(w);
    expect(advice).toEqual([{ squad: 0, order: { hold: 0.2, push: 0.3 }, aggression: [0.2, 0.5, 0.3] }]);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.probs.order).toEqual({ hold: 0.2, push: 0.3 });
    // The raw answer stays as the server sent it.
    expect(entries[0]!.answer).toBe(raw);
  });

  it('drops the advice when no feasible weight is left: nothing handed over, nothing logged', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    const w = pairWorld({ kind: 'dog', at: WEST }, { kind: 'dog', at: WEST_2 });
    w.tick = 10;
    a.tick(w);
    calls[0]!.resolve(answerWith({ raiseAlarm: 1 }));
    await flush();
    expect(a.take(w)).toEqual([]);
    expect(entries).toHaveLength(0);
  });

  it('filters by the world at take time, not at send time', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    const w = pairWorld({ kind: 'guard', at: WEST }, { kind: 'guard', at: WEST_2 });
    w.tick = 10;
    a.tick(w);
    expect(criteriaOf(calls[0]!.req)).toEqual([...ORDER_IDS]);
    calls[0]!.resolve(answerWith({ push: 0.4, raiseAlarm: 0.6 }));
    await flush();
    // The alarm went on while the request was out.
    w.alarm.active = true;
    w.tick = 30;
    expect(a.take(w)).toEqual([{ squad: 0, order: { push: 0.4 }, aggression: [0.2, 0.5, 0.3] }]);
    expect(entries[0]!.probs.order).toEqual({ push: 0.4 });
  });

  it('a feasible order with weight 0 next to an infeasible positive weight is dropped, not logged', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    const w = pairWorld({ kind: 'dog', at: WEST }, { kind: 'dog', at: WEST_2 });
    w.tick = 10;
    a.tick(w);
    calls[0]!.resolve(answerWith({ hold: 0, raiseAlarm: 1 }));
    await flush();
    expect(a.take(w)).toEqual([]);
    expect(entries).toHaveLength(0);
  });

  it('dropping the advice of one squad keeps the advice of another in the same take', async () => {
    const entries: DecisionLogEntry[] = [];
    const { a, calls } = await connected((e) => entries.push(e));
    // Squad 0: two dogs by the switch; squad 2: a lone guard by the switch.
    const objects: LevelObject[] = [
      { type: 'enemy', kind: 'dog', x: 2.5, y: 2.5, facing: 'E' },
      { type: 'enemy', kind: 'dog', x: 3.5, y: 2.5, facing: 'E' },
      { type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'E' },
    ];
    const level = parseLevel({ id: 't', name: 'T', grid: GRID, objects, player: { x: 12.5, y: 1.5, facing: 'W' } });
    const w = createWorld(level, 3, DEFAULT_LOADOUT);
    enemy(w, 0).partner = 1;
    enemy(w, 1).partner = 0;
    for (const e of w.enemies) { e.state = 'chase'; e.lastSeen = { x: w.player.pos.x, y: w.player.pos.y }; }
    w.tick = 10;
    a.tick(w);
    calls[0]!.resolve(answerWith({ raiseAlarm: 1 }));
    await flush();
    a.tick(w);
    expect(calls).toHaveLength(2);
    expect(criteriaOf(calls[1]!.req)).toContain('raiseAlarm');
    calls[1]!.resolve(answerWith({ push: 0.4, raiseAlarm: 0.6 }));
    await flush();
    expect(a.take(w)).toEqual([{ squad: 2, order: { push: 0.4, raiseAlarm: 0.6 }, aggression: [0.2, 0.5, 0.3] }]);
    expect(entries.map((e) => e.squad)).toEqual([2]);
  });
});
