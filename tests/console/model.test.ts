import { describe, expect, it } from 'vitest';
import { DEMO_MESSAGES } from '../../src/console/demo';
import {
  CARDS_MAX,
  RUNS_MAX,
  STALE_MS,
  initialState,
  isStale,
  reduce,
  type ConsoleState,
} from '../../src/console/model';
import type { OrderId } from '../../src/sim/types';
import type { DecisionLogEntry } from '../../src/tactics/log';
import { score, type DecisionOutcome, type Lifetime } from '../../src/tactics/outcome';
import { QUESTIONS, type DecisionRequest } from '../../src/tactics/state';
import type { RunSummary, TelemetryMessage } from '../../src/tactics/telemetry';

const SESSION = 'sess-a';

function request(situation = '2 of 2 alive, player in sight, 1 shots heard, alarm off, 3 doors near.'): DecisionRequest {
  return {
    state: {
      situation,
      members: [
        {
          kind: 'guard',
          health: 25,
          state: 'chase',
          tile: [4.5, 2.5],
          seesPlayer: true,
          lastSeen: [7.5, 2.5],
          distanceToLastSeen: 3,
        },
      ],
      playerSeenAt: [7.5, 2.5],
      heardShotsLast3s: 1,
      alarm: 'off',
      alarmSwitchSteps: null,
      doorsWithin8: 3,
      partnerAlive: true,
    },
    questions: QUESTIONS,
  };
}

type Entry = DecisionLogEntry & { decision: string };

function decision(id: string, over: Partial<Entry> = {}, session = SESSION): TelemetryMessage {
  const entry: Entry = {
    decision: id,
    tick: 120,
    squad: 0,
    latencyMs: 340,
    request: request(),
    probs: { squad: 0, order: { hold: 2, push: 1, flank: 1 }, aggression: [1, 2, 1] },
    prompt: 'v1',
    answer: { answers: { order: { probabilities: { hold: 0.5 } } } },
    chosen: 'push',
    vanilla: [{ id: 0, state: 'chase' }],
    ...over,
  };
  return { v: 1, session, type: 'decision', entry };
}

function outcome(id: string, over: Partial<DecisionOutcome> = {}): TelemetryMessage {
  const o: DecisionOutcome = {
    decision: id,
    squad: 0,
    prompt: 'v1',
    order: 'push',
    startTick: 120,
    endTick: 480,
    reason: 'ttl',
    dmgDealt: 20,
    killedPlayer: false,
    hpLost: 10,
    deaths: 0,
    score: 10,
    ...over,
  };
  return { v: 1, session: SESSION, type: 'outcome', outcome: o };
}

function lifetime(over: Partial<Lifetime> = {}): TelemetryMessage {
  const l: Lifetime = {
    enemy: 1,
    kind: 'guard',
    squad: 0,
    prompt: 'v1',
    firstContactTick: 100,
    endTick: 400,
    died: true,
    ...over,
  };
  return { v: 1, session: SESSION, type: 'lifetime', lifetime: l };
}

function run(over: Partial<RunSummary> = {}, session = SESSION): TelemetryMessage {
  const r: RunSummary = {
    level: 'Gatehouse',
    result: 'died',
    ticks: 3600,
    playerDamageTaken: 100,
    damageByPrompt: { v1: 60, none: 40 },
    decisionsByPrompt: { v1: 4 },
    ...over,
  };
  return { v: 1, session, type: 'run', run: r };
}

function status(over: Record<string, unknown> = {}, session = SESSION): TelemetryMessage {
  return {
    v: 1,
    session,
    type: 'status',
    status: 'connected',
    arms: ['v1', 'v2'],
    squads: 2,
    playerHealth: 75,
    enemiesAlive: 9,
    enemiesTotal: 11,
    postErrors: 0,
    ...over,
  } as TelemetryMessage;
}

const replay = (msgs: readonly unknown[], start: ConsoleState = initialState(), now = 1000): ConsoleState =>
  msgs.reduce<ConsoleState>((s, m) => reduce(s, m as TelemetryMessage, now), start);

function deepFreeze<T>(v: T): T {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
}

describe('initialState', () => {
  it('is empty: no session, status off, no cards, runs or messages', () => {
    expect(initialState()).toEqual({
      session: null,
      status: 'off',
      arms: [],
      cards: [],
      board: { playerHealth: 0, enemiesAlive: 0, enemiesTotal: 0, byPrompt: {} },
      runs: [],
      lastMessageAt: null,
    });
  });

  it('returns a fresh object each time', () => {
    expect(initialState()).not.toBe(initialState());
  });
});

describe('decision messages', () => {
  it('make a card with probabilities normalized to 1 in ORDER_IDS order, zeros dropped', () => {
    const m = decision('0:0:120', { probs: { squad: 0, order: { flank: 1, hold: 2, push: 1, ambush: 0 }, aggression: [1, 2, 1] } });
    const s = reduce(initialState(), m, 1000);
    expect(s.cards).toHaveLength(1);
    const c = s.cards[0]!;
    expect(c.orders).toEqual([
      { id: 'hold', p: 0.5 },
      { id: 'push', p: 0.25 },
      { id: 'flank', p: 0.25 },
    ]);
    expect(c.orders.reduce((a, o) => a + o.p, 0)).toBeCloseTo(1, 12);
    expect(c.aggression).toEqual([0.25, 0.5, 0.25]);
    expect(c).toMatchObject({
      decision: '0:0:120',
      squad: 0,
      prompt: 'v1',
      situation: '2 of 2 alive, player in sight, 1 shots heard, alarm off, 3 doors near.',
      chosen: 'push',
      latencyMs: 340,
    });
    expect(c.outcome).toBeUndefined();
    expect(c.raw.request).toEqual(request());
    expect(c.raw.answer).toEqual({ answers: { order: { probabilities: { hold: 0.5 } } } });
  });

  it('uses DEFAULT_PROMPT_ID without a prompt and a null answer without one', () => {
    const m = decision('0:0:120', { prompt: undefined, answer: undefined });
    const c = reduce(initialState(), m, 1000).cards[0]!;
    expect(c.prompt).toBe('v1');
    expect(c.raw.answer).toBeNull();
  });

  it('leaves chosen unset when the entry has none or an unknown one', () => {
    const none = reduce(initialState(), decision('a', { chosen: undefined }), 1).cards[0]!;
    expect(none.chosen).toBeUndefined();
    const bad = reduce(initialState(), decision('b', { chosen: 'charge' as OrderId }), 1).cards[0]!;
    expect(bad.chosen).toBeUndefined();
  });

  it('drops non-finite, negative, non-number and unknown order weights before normalizing', () => {
    const order = { hold: Number.NaN, push: -1, flank: Infinity, ambush: '3', fallBack: 1, raiseAlarm: 3, charge: 5 };
    const m = decision('x', { probs: { squad: 0, order: order as never, aggression: [0, 1, 0] } });
    expect(reduce(initialState(), m, 1).cards[0]!.orders).toEqual([
      { id: 'fallBack', p: 0.25 },
      { id: 'raiseAlarm', p: 0.75 },
    ]);
  });

  it('gives no orders when no weight is valid', () => {
    for (const order of [{}, { hold: 0, push: 0 }, { hold: -1 }, null, 'push']) {
      const m = decision('x', { probs: { squad: 0, order: order as never, aggression: [0, 1, 0] } });
      expect(reduce(initialState(), m, 1).cards[0]!.orders).toEqual([]);
    }
  });

  it('falls back to normal aggression [0, 1, 0] for an invalid triple', () => {
    const bad: unknown[] = [[0, 0, 0], [1, 2], [1, 2, 3, 4], [1, -1, 1], [1, Number.NaN, 1], [1, Infinity, 1], ['1', 1, 1], null, {}];
    for (const aggression of bad) {
      const m = decision('x', { probs: { squad: 0, order: { hold: 1 }, aggression: aggression as never } });
      expect(reduce(initialState(), m, 1).cards[0]!.aggression).toEqual([0, 1, 0]);
    }
  });

  it('keeps cards newest first, at most CARDS_MAX: the 13th pushes out the oldest', () => {
    expect(CARDS_MAX).toBe(12);
    const msgs = Array.from({ length: 13 }, (_, i) => decision(`d${i}`, { tick: i }));
    const s = replay(msgs);
    expect(s.cards).toHaveLength(12);
    expect(s.cards[0]!.decision).toBe('d12');
    expect(s.cards[11]!.decision).toBe('d1');
    expect(s.cards.some((c) => c.decision === 'd0')).toBe(false);
    expect(s.board.byPrompt['v1']!.decisions).toBe(13);
  });

  it('replaces a card with the same decision id in place and does not count it again', () => {
    const s1 = replay([decision('a'), decision('b'), decision('c')]);
    const s2 = reduce(s1, decision('b', { chosen: 'ambush', latencyMs: 999 }), 2000);
    expect(s2.cards.map((c) => c.decision)).toEqual(['c', 'b', 'a']);
    expect(s2.cards[1]).toMatchObject({ chosen: 'ambush', latencyMs: 999 });
    expect(s2.board.byPrompt['v1']!.decisions).toBe(3);
  });

  it('keeps an attached outcome when its card is replaced', () => {
    const s1 = replay([decision('a'), outcome('a')]);
    const s2 = reduce(s1, decision('a', { chosen: 'hold' }), 2000);
    expect(s2.cards[0]!.outcome).toEqual(s1.cards[0]!.outcome);
    expect(s2.cards[0]!.chosen).toBe('hold');
  });

  it('counts decisions per prompt', () => {
    const s = replay([decision('a'), decision('b', { prompt: 'v2' }), decision('c', { prompt: 'v2' })]);
    expect(s.board.byPrompt['v1']!.decisions).toBe(1);
    expect(s.board.byPrompt['v2']!.decisions).toBe(2);
  });
});

describe('outcome messages', () => {
  it('attach to their card and update byPrompt', () => {
    const s = replay([decision('a'), decision('b'), outcome('a', { score: 30, dmgDealt: 40, deaths: 0 })]);
    expect(s.cards[1]!.decision).toBe('a');
    expect(s.cards[1]!.outcome).toMatchObject({ decision: 'a', score: 30 });
    expect(s.cards[0]!.outcome).toBeUndefined();
    expect(s.board.byPrompt['v1']).toMatchObject({ decisions: 2, meanScore: 30, dmgDealt: 40, deaths: 0 });
  });

  it('average score and sum damage and deaths per prompt', () => {
    const s = replay([
      outcome('a', { score: 30, dmgDealt: 40, deaths: 0 }),
      outcome('b', { score: -90, dmgDealt: 10, deaths: 2 }),
      outcome('c', { prompt: 'v2', score: 5, dmgDealt: 5, deaths: 1 }),
    ]);
    expect(s.board.byPrompt['v1']).toMatchObject({ meanScore: -30, dmgDealt: 50, deaths: 2 });
    expect(s.board.byPrompt['v2']).toMatchObject({ meanScore: 5, dmgDealt: 5, deaths: 1, decisions: 0 });
  });

  it('update byPrompt even when their card is no longer kept', () => {
    const msgs = [decision('old'), ...Array.from({ length: 12 }, (_, i) => decision(`d${i}`))];
    const s = replay([...msgs, outcome('old', { score: 7 })]);
    expect(s.cards.some((c) => c.decision === 'old')).toBe(false);
    expect(s.cards.every((c) => c.outcome === undefined)).toBe(true);
    expect(s.board.byPrompt['v1']!.meanScore).toBe(7);
  });

  it('leave meanScore 0 for a prompt with decisions but no outcome', () => {
    const s = replay([decision('a')]);
    expect(s.board.byPrompt['v1']).toMatchObject({ decisions: 1, meanScore: 0, dmgDealt: 0, deaths: 0, lifetimes: [] });
  });
});

describe('lifetime messages', () => {
  it('add endTick - firstContactTick under their prompt, "none" without one', () => {
    const s = replay([
      lifetime({ firstContactTick: 100, endTick: 400 }),
      lifetime({ enemy: 2, firstContactTick: 50, endTick: 60 }),
      lifetime({ enemy: 3, prompt: null, firstContactTick: 10, endTick: 70 }),
    ]);
    expect(s.board.byPrompt['v1']!.lifetimes).toEqual([300, 10]);
    expect(s.board.byPrompt['none']!.lifetimes).toEqual([60]);
    expect(s.board.byPrompt['none']!.decisions).toBe(0);
  });
});

describe('status messages', () => {
  it('set status, arms and the board counts', () => {
    const s = reduce(initialState(), status({ status: 'noServer', arms: ['v2'], playerHealth: 40, enemiesAlive: 3, enemiesTotal: 8 }), 5);
    expect(s.status).toBe('noServer');
    expect(s.arms).toEqual(['v2']);
    expect(s.board).toMatchObject({ playerHealth: 40, enemiesAlive: 3, enemiesTotal: 8 });
  });
});

describe('run messages', () => {
  it('are appended oldest first', () => {
    const s = replay([run({ result: 'died' }), run({ result: 'complete' })]);
    expect(s.runs.map((r) => r.result)).toEqual(['died', 'complete']);
  });

  it('keep at most RUNS_MAX, dropping the oldest', () => {
    expect(RUNS_MAX).toBe(50);
    const s = replay(Array.from({ length: 53 }, (_, i) => run({ ticks: i })));
    expect(s.runs).toHaveLength(50);
    expect(s.runs[0]!.ticks).toBe(3);
    expect(s.runs[49]!.ticks).toBe(52);
  });
});

describe('sessions', () => {
  it('the first message sets the session', () => {
    expect(reduce(initialState(), status(), 1).session).toBe(SESSION);
  });

  it('a new session clears cards, board, status and arms but keeps runs, then applies its message', () => {
    const old = replay([decision('a'), outcome('a'), lifetime(), status(), run()]);
    expect(old.cards).toHaveLength(1);
    const s = reduce(old, decision('z', { prompt: 'v2' }, 'sess-b'), 9000);
    expect(s.session).toBe('sess-b');
    expect(s.cards.map((c) => c.decision)).toEqual(['z']);
    expect(s.board).toEqual({
      playerHealth: 0,
      enemiesAlive: 0,
      enemiesTotal: 0,
      byPrompt: { v2: { ...s.board.byPrompt['v2']!, decisions: 1, meanScore: 0, dmgDealt: 0, deaths: 0, lifetimes: [] } },
    });
    expect(s.status).toBe('off');
    expect(s.arms).toEqual([]);
    expect(s.runs).toEqual(old.runs);
    expect(s.lastMessageAt).toBe(9000);
  });

  it('a run from a new session is kept after the old runs', () => {
    const s = replay([run({ ticks: 2 }, 'sess-b')], replay([run({ ticks: 1 })]), 1000 + STALE_MS + 1);
    expect(s.runs.map((r) => r.ticks)).toEqual([1, 2]);
    expect(s.session).toBe('sess-b');
  });
});

describe('isStale', () => {
  it('is true before any message', () => {
    expect(isStale(initialState(), 0)).toBe(true);
  });

  it('turns true only more than STALE_MS after the last message', () => {
    expect(STALE_MS).toBe(5000);
    const s = reduce(initialState(), status(), 10_000);
    expect(s.lastMessageAt).toBe(10_000);
    expect(isStale(s, 10_000)).toBe(false);
    expect(isStale(s, 15_000)).toBe(false);
    expect(isStale(s, 15_001)).toBe(true);
  });

  it('every accepted message type bumps lastMessageAt', () => {
    let s = initialState();
    const msgs = [decision('a'), outcome('a'), lifetime(), run(), status()];
    msgs.forEach((m, i) => {
      s = reduce(s, m, 100 + i);
      expect(s.lastMessageAt).toBe(100 + i);
    });
  });
});

describe('malformed messages', () => {
  const throwing = { v: 1, session: SESSION, type: 'status' };
  Object.defineProperty(throwing, 'status', {
    get() {
      throw new Error('boom');
    },
    enumerable: true,
  });

  const entryWithout = (key: string): unknown => {
    const m = decision('a') as unknown as { entry: Record<string, unknown> };
    const entry = { ...m.entry };
    delete entry[key];
    return { ...m, entry };
  };
  const withField = (base: TelemetryMessage, key: string, value: unknown): unknown => {
    const inner = Object.keys(base).find((k) => !['v', 'session', 'type'].includes(k))!;
    const rec = base as unknown as Record<string, Record<string, unknown>>;
    if (base.type === 'status') return { ...base, [key]: value };
    return { ...base, [inner]: { ...rec[inner], [key]: value } };
  };

  const cases: [string, unknown][] = [
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
    ['a string', 'decision'],
    ['an array', [decision('a')]],
    ['an empty object', {}],
    ['version 2', { ...decision('a'), v: 2 }],
    ['version "1"', { ...decision('a'), v: '1' }],
    ['a numeric session', { ...decision('a'), session: 7 }],
    ['no session', { v: 1, type: 'status', status: 'connected' }],
    ['an unknown type', { v: 1, session: SESSION, type: 'hello' }],
    ['a decision without entry', { v: 1, session: SESSION, type: 'decision' }],
    ['a decision with entry null', { v: 1, session: SESSION, type: 'decision', entry: null }],
    ['a decision without id', entryWithout('decision')],
    ['a decision without squad', entryWithout('squad')],
    ['a decision without latency', entryWithout('latencyMs')],
    ['a decision without request', entryWithout('request')],
    ['a decision without probs', entryWithout('probs')],
    ['a decision without situation', withField(decision('a'), 'request', { state: {} })],
    ['a decision with NaN squad', withField(decision('a'), 'squad', Number.NaN)],
    ['an outcome without outcome', { v: 1, session: SESSION, type: 'outcome' }],
    ['an outcome without score', withField(outcome('a'), 'score', undefined)],
    ['an outcome with a string score', withField(outcome('a'), 'score', '10')],
    ['an outcome without prompt', withField(outcome('a'), 'prompt', undefined)],
    ['an outcome without decision', withField(outcome('a'), 'decision', 3)],
    ['an outcome with Infinity damage', withField(outcome('a'), 'dmgDealt', Infinity)],
    ['an outcome without deaths', withField(outcome('a'), 'deaths', null)],
    ['a lifetime without lifetime', { v: 1, session: SESSION, type: 'lifetime' }],
    ['a lifetime without endTick', withField(lifetime(), 'endTick', undefined)],
    ['a lifetime with a string firstContactTick', withField(lifetime(), 'firstContactTick', '1')],
    ['a run without run', { v: 1, session: SESSION, type: 'run' }],
    ['a run with an unknown result', withField(run(), 'result', 'won')],
    ['a run without ticks', withField(run(), 'ticks', undefined)],
    ['a run without level', withField(run(), 'level', 5)],
    ['a run with damageByPrompt null', withField(run(), 'damageByPrompt', null)],
    ['a status with an unknown status', status({ status: 'online' })],
    ['a status with arms not an array', status({ arms: 'v1' })],
    ['a status with a non-string arm', status({ arms: ['v1', 2] })],
    ['a status without playerHealth', status({ playerHealth: undefined })],
    ['a status with NaN enemiesAlive', status({ enemiesAlive: Number.NaN })],
    ['a status with a string enemiesTotal', status({ enemiesTotal: '11' })],
    ['an object whose getter throws', throwing],
  ];

  it.each(cases)('%s returns the same state', (_name, m) => {
    const before = replay([decision('k'), status(), run()]);
    const snapshot = JSON.stringify(before);
    let after: ConsoleState | undefined;
    expect(() => {
      after = reduce(before, m as TelemetryMessage, 99_999);
    }).not.toThrow();
    expect(after).toBe(before);
    expect(JSON.stringify(after)).toBe(snapshot);
  });

  it('a malformed message from another session does not reset the state', () => {
    const before = replay([decision('k')]);
    const bad = { ...withField(status({}, 'sess-b') as TelemetryMessage, 'playerHealth', 'x') as object };
    expect(reduce(before, bad as TelemetryMessage, 5)).toBe(before);
  });
});

describe('purity', () => {
  it('never mutates the state or the message', () => {
    const msgs = [
      decision('a'),
      decision('b', { prompt: 'v2' }),
      outcome('a'),
      outcome('gone', { prompt: 'v2', score: -60 }),
      lifetime(),
      lifetime({ prompt: null }),
      status(),
      run(),
      decision('a', { chosen: 'flank' }),
      decision('n', {}, 'sess-b'),
      run({}, 'sess-b'),
    ].map(deepFreeze);
    const snapshots = msgs.map((m) => JSON.stringify(m));
    let s = deepFreeze(initialState());
    for (const [i, m] of msgs.entries()) {
      const json = JSON.stringify(s);
      const next = reduce(s, m, 1 + i * (STALE_MS + 1));
      expect(next).not.toBe(s);
      expect(JSON.stringify(s)).toBe(json);
      s = deepFreeze(next);
    }
    expect(msgs.map((m) => JSON.stringify(m))).toEqual(snapshots);
  });

  it('gives equal states for the same messages', () => {
    const msgs = [decision('a'), outcome('a'), lifetime(), status(), run()];
    expect(replay(msgs)).toEqual(replay(msgs));
  });
});

describe('DEMO_MESSAGES', () => {
  it('are version 1 messages of the demo session', () => {
    expect(DEMO_MESSAGES.length).toBeGreaterThan(0);
    for (const m of DEMO_MESSAGES) {
      expect(m.v).toBe(1);
      expect(m.session).toBe('demo');
    }
  });

  it('cover two squads, prompts v1 and v2, scores of both signs, a player kill, a died run, lifetimes and status', () => {
    const decisions = DEMO_MESSAGES.flatMap((m) => (m.type === 'decision' ? [m.entry] : []));
    const outcomes = DEMO_MESSAGES.flatMap((m) => (m.type === 'outcome' ? [m.outcome] : []));
    expect(new Set(decisions.map((e) => e.squad)).size).toBeGreaterThanOrEqual(2);
    expect(new Set(decisions.map((e) => e.prompt))).toEqual(new Set(['v1', 'v2']));
    expect(outcomes.some((o) => o.score > 0)).toBe(true);
    expect(outcomes.some((o) => o.score < 0)).toBe(true);
    expect(outcomes.some((o) => o.killedPlayer)).toBe(true);
    expect(DEMO_MESSAGES.some((m) => m.type === 'run' && m.run.result === 'died')).toBe(true);
    expect(DEMO_MESSAGES.some((m) => m.type === 'lifetime')).toBe(true);
    expect(DEMO_MESSAGES.some((m) => m.type === 'status')).toBe(true);
    for (const e of decisions) {
      expect(typeof e.request.state.situation).toBe('string');
      expect(e.request.state.members.length).toBeGreaterThan(0);
      expect(e.request.questions).toEqual(QUESTIONS);
    }
  });

  it('carry scores as OutcomeTracker computes them', () => {
    for (const m of DEMO_MESSAGES) if (m.type === 'outcome') expect(m.outcome.score, m.outcome.decision).toBe(score(m.outcome));
  });

  it('every demo message is accepted by reduce', () => {
    let s = initialState();
    DEMO_MESSAGES.forEach((m, i) => {
      const next = reduce(s, m, 1000 + i);
      expect(next, `message ${i} (${m.type})`).not.toBe(s);
      s = next;
    });
  });

  it('replay into non-empty cards, a filled board and byPrompt for v1 and v2', () => {
    let s = initialState();
    expect(() => {
      s = replay(DEMO_MESSAGES);
    }).not.toThrow();
    expect(s.session).toBe('demo');
    expect(s.cards.length).toBeGreaterThan(0);
    expect(s.cards.some((c) => c.outcome !== undefined)).toBe(true);
    expect(s.cards.some((c) => c.orders.length > 0 && c.chosen !== undefined)).toBe(true);
    for (const p of ['v1', 'v2']) {
      const b = s.board.byPrompt[p]!;
      expect(b, p).toBeDefined();
      expect(b.decisions).toBeGreaterThan(0);
      expect(b.lifetimes.length).toBeGreaterThan(0);
    }
    expect(s.status).toBe('connected');
    expect(s.arms).toEqual(['v1', 'v2']);
    expect(s.board.enemiesTotal).toBeGreaterThan(0);
    expect(s.board.playerHealth).toBeGreaterThan(0);
    expect(s.runs.some((r) => r.result === 'died')).toBe(true);
  });
});

describe('card times (look gate round 2)', () => {
  it('stamps a new card with the reduce time and the entry tick', () => {
    const s = reduce(initialState(), decision('a', { tick: 4980 }), 1_765_800_000_123);
    expect(s.cards[0]!.at).toBe(1_765_800_000_123);
    expect(s.cards[0]!.tick).toBe(4980);
  });

  it('keeps each card its own arrival time, newest first', () => {
    let s = reduce(initialState(), decision('a', { tick: 100 }), 1000);
    s = reduce(s, decision('b', { tick: 220 }), 3000);
    s = reduce(s, decision('c', { tick: 340 }), 5000);
    expect(s.cards.map((c) => [c.decision, c.at, c.tick])).toEqual([
      ['c', 5000, 340],
      ['b', 3000, 220],
      ['a', 1000, 100],
    ]);
  });

  it('updates at and tick when a card with the same id is replaced', () => {
    const s1 = replay([decision('a'), decision('b', { tick: 200 }), decision('c')], initialState(), 1000);
    const s2 = reduce(s1, decision('b', { tick: 260 }), 7000);
    expect(s2.cards.map((c) => c.at)).toEqual([1000, 7000, 1000]);
    expect(s2.cards[1]!.tick).toBe(260);
  });

  it('leaves at alone when an outcome, a status or another card arrives', () => {
    let s = reduce(initialState(), decision('a'), 1000);
    s = reduce(s, outcome('a'), 2000);
    s = reduce(s, status(), 3000);
    s = reduce(s, decision('b'), 4000);
    expect(s.cards.find((c) => c.decision === 'a')!.at).toBe(1000);
    expect(s.lastMessageAt).toBe(4000);
  });

  it('accepts a decision whose tick is missing or not finite and leaves tick out', () => {
    for (const tick of [Number.NaN, Number.POSITIVE_INFINITY, '120', null, undefined]) {
      const m = decision('a', { tick: tick as unknown as number });
      const s = reduce(initialState(), m, 1000);
      expect(s.cards).toHaveLength(1);
      expect(s.cards[0]!.tick).toBeUndefined();
      expect('tick' in s.cards[0]!).toBe(false);
      expect(s.cards[0]!.at).toBe(1000);
    }
  });
});
