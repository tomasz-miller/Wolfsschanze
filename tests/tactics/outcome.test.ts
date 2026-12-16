import { describe, expect, it } from 'vitest';
import { DT } from '../../src/core/fixedStep';
import { BOSS_ARENA_LEVEL, TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { ENEMY_HEALTH, ORDER_TTL } from '../../src/sim/tuning';
import type { AiState, Enemy, OrderId, SimEvent, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';
import { TacticsLog, type DecisionLogEntry } from '../../src/tactics/log';
import {
  OutcomeTracker,
  SCORE_WEIGHTS,
  decisionId,
  score,
  type DecisionOutcome,
  type Lifetime,
} from '../../src/tactics/outcome';
import { DEFAULT_PROMPT_ID } from '../../src/tactics/prompts';
import { buildRequest } from '../../src/tactics/state';

// Guards 0 and 1 are alert partners (squad 0); guard 2 stands alone far east (squad 2).
const HALL = ['##############', '#............#', '#............#', '#............#', '##############'];
const GUARDS: LevelObject[] = [
  { type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'S' },
  { type: 'enemy', kind: 'guard', x: 3.5, y: 1.5, facing: 'S' },
  { type: 'enemy', kind: 'guard', x: 11.5, y: 3.5, facing: 'W' },
];

function mk(seed = 5): World {
  const level = parseLevel({ id: 't', name: 'T', grid: HALL, objects: GUARDS, player: { x: 6, y: 2, facing: 'E' } });
  return createWorld(level, seed, DEFAULT_LOADOUT);
}

const TTL_TICKS = Math.round(ORDER_TTL / DT);
const request = buildRequest(createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT), 0);
const enemy = (w: World, id: number): Enemy => w.enemies.find((e) => e.id === id)!;
const setStates = (w: World, states: Record<number, AiState>): void => {
  for (const [id, s] of Object.entries(states)) enemy(w, Number(id)).state = s;
};

function entry(squad: number, tick: number, chosen: OrderId, prompt?: string): DecisionLogEntry & { chosen: OrderId } {
  return {
    tick,
    squad,
    latencyMs: 100,
    request,
    probs: { squad, order: { [chosen]: 1 }, aggression: [0, 1, 0] },
    ...(prompt === undefined ? {} : { prompt }),
    chosen,
    vanilla: [],
  };
}

/** Kills `id` the way damageEnemy leaves it and returns the batch events for it. */
function kill(w: World, id: number, dmg: number): SimEvent[] {
  const e = enemy(w, id);
  e.health = 0;
  e.state = 'dead';
  return [
    { t: 'hit', target: id, dmg },
    { t: 'death', enemy: id },
  ];
}

const hurt = (w: World, id: number, dmg: number): SimEvent => {
  enemy(w, id).health -= dmg;
  return { t: 'hit', target: id, dmg };
};

const outcomes = (rs: (DecisionOutcome | Lifetime)[]): DecisionOutcome[] =>
  rs.filter((r): r is DecisionOutcome => 'decision' in r);
const lifetimes = (rs: (DecisionOutcome | Lifetime)[]): Lifetime[] =>
  rs.filter((r): r is Lifetime => 'enemy' in r && !('decision' in r));

describe('decision outcome helpers (AI-PROMPT Task 2)', () => {
  it('decisionId is epoch:squad:tick', () => {
    expect(decisionId(2, 5, 300)).toBe('2:5:300');
    expect(decisionId(0, 0, 0)).toBe('0:0:0');
  });

  it('score = dmgDealt + 100 per killed player - hpLost - 50 per death', () => {
    expect(SCORE_WEIGHTS).toEqual({ killPlayer: 100, death: 50 });
    expect(score({ dmgDealt: 12, killedPlayer: true, hpLost: 30, deaths: 1 })).toBe(12 + 100 - 30 - 50);
    expect(score({ dmgDealt: 0, killedPlayer: false, hpLost: 0, deaths: 0 })).toBe(0);
  });
});

describe('OutcomeTracker windows (AI-PROMPT Task 2)', () => {
  it(`closes a window after ORDER_TTL (${TTL_TICKS} ticks) with reason ttl and its score`, () => {
    expect(TTL_TICKS).toBe(360);
    const w = mk();
    const t = new OutcomeTracker();
    t.startLevel(3);
    setStates(w, { 0: 'chase', 1: 'chase' });
    w.tick = 101; // the step at tick 100 drew the order
    t.open(entry(0, 100, 'push'), w);
    expect(outcomes(t.track([{ t: 'orderChosen', squad: 0, order: 'push' }], w))).toEqual([]);
    w.tick = 200;
    t.track([{ t: 'hit', target: 'player', dmg: 7, by: 0 }, hurt(w, 1, 10), { t: 'hit', target: 'player', dmg: 4 }], w);
    w.tick = 100 + TTL_TICKS - 1;
    expect(outcomes(t.track([], w))).toEqual([]);
    w.tick = 100 + TTL_TICKS;
    const out = outcomes(t.track([], w));
    expect(out).toEqual([
      {
        decision: '3:0:100',
        squad: 0,
        prompt: DEFAULT_PROMPT_ID,
        order: 'push',
        startTick: 100,
        endTick: 100 + TTL_TICKS,
        reason: 'ttl',
        dmgDealt: 7,
        killedPlayer: false,
        hpLost: 10,
        deaths: 0,
        score: 7 - 10,
      },
    ]);
    // Closed for good.
    w.tick += 1;
    expect(outcomes(t.track([], w))).toEqual([]);
    expect(outcomes(t.endLevel(w))).toEqual([]);
  });

  it('a second decision of the same squad closes the first with reason replaced', () => {
    const w = mk();
    const t = new OutcomeTracker();
    setStates(w, { 0: 'chase', 1: 'search', 2: 'chase' });
    w.tick = 101;
    t.open(entry(0, 100, 'push', 'v1'), w);
    t.open(entry(2, 100, 'hold', 'v1'), w);
    t.track([], w);
    w.tick = 150;
    t.track([{ t: 'hit', target: 'player', dmg: 5, by: 1 }], w);
    w.tick = 221;
    t.open(entry(0, 220, 'flank', 'v2'), w);
    const res = outcomes(t.track([{ t: 'hit', target: 'player', dmg: 9, by: 0 }], w));
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({
      decision: '0:0:100',
      prompt: 'v1',
      order: 'push',
      reason: 'replaced',
      startTick: 100,
      endTick: 221,
      dmgDealt: 5,
    });
    // The new window took this batch's hit; the other squad's window is untouched.
    const end = outcomes(t.endLevel(w));
    expect(end.map((o) => [o.decision, o.reason, o.dmgDealt])).toEqual([
      ['0:0:220', 'levelEnd', 9],
      ['0:2:100', 'levelEnd', 0],
    ]);
    expect(end[0]!.prompt).toBe('v2');
  });

  it('both members dead: reason wiped, overkill capped at remaining health', () => {
    const w = mk();
    const t = new OutcomeTracker();
    setStates(w, { 0: 'chase', 1: 'chase' });
    const h0 = enemy(w, 0).health;
    expect(h0).toBeLessThan(250);
    enemy(w, 1).health = 20;
    w.tick = 101;
    t.open(entry(0, 100, 'push'), w);
    t.track([], w);
    w.tick = 130;
    expect(outcomes(t.track(kill(w, 0, 250), w))).toEqual([]);
    w.tick = 140;
    const res = outcomes(t.track(kill(w, 1, 50), w));
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ reason: 'wiped', endTick: 140, hpLost: h0 + 20, deaths: 2 });
    expect(res[0]!.score).toBe(-(h0 + 20) - 2 * SCORE_WEIGHTS.death);
  });

  it("the open batch's hits count from the health the members had before them", () => {
    const w = mk();
    const t = new OutcomeTracker();
    setStates(w, { 0: 'chase', 1: 'chase' });
    // The step that drew the order also hit guard 0 for 15: open sees h0 - 15, track gets the hit.
    const h0 = enemy(w, 0).health;
    expect(h0).toBeGreaterThan(15);
    const batch: SimEvent[] = [{ t: 'orderChosen', squad: 0, order: 'push' }, hurt(w, 0, 15)];
    w.tick = 101;
    t.open(entry(0, 100, 'push'), w);
    t.track(batch, w);
    w.tick = 120;
    t.track(kill(w, 0, 150), w); // overkill: only h0 - 15 left
    w.tick = 100 + TTL_TICKS;
    const [o] = outcomes(t.track([], w));
    expect(o).toMatchObject({ reason: 'ttl', hpLost: h0, deaths: 1 });
  });

  it('without a track() before the draw, a member killed in the draw batch counts as living at open, overkill capped at full health', () => {
    const w = mk();
    const t = new OutcomeTracker();
    setStates(w, { 0: 'chase', 1: 'chase' });
    // Fallback path: no track() ran before the step that drew the order (first step of a level), so the tracker has
    // no health snapshot and rebuilds health at the draw from the batch, capped at the kind's ENEMY_HEALTH.
    w.tick = 101;
    const batch: SimEvent[] = [{ t: 'orderChosen', squad: 0, order: 'push' }, ...kill(w, 0, 250)];
    t.open(entry(0, 100, 'push'), w);
    expect(outcomes(t.track(batch, w))).toEqual([]);
    w.tick = 100 + TTL_TICKS;
    const [o] = outcomes(t.track([], w));
    expect(o).toMatchObject({ reason: 'ttl', hpLost: ENEMY_HEALTH.guard, deaths: 1 });
  });

  it('kill on the draw tick counts only the health it had', () => {
    const w = mk();
    const t = new OutcomeTracker();
    t.startLevel(1);
    setStates(w, { 2: 'chase' });
    enemy(w, 2).health = 5;
    // The step before the draw: track() sees the lone guard 2 (squad 2) at 5 hp.
    w.tick = 100;
    t.track([], w);
    // The step at tick 100 draws the order and kills guard 2 with a 20-dmg hit.
    w.tick = 101;
    const batch: SimEvent[] = [{ t: 'orderChosen', squad: 2, order: 'push' }, ...kill(w, 2, 20)];
    t.open(entry(2, 100, 'push'), w);
    const res = outcomes(t.track(batch, w));
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ decision: '1:2:100', reason: 'wiped', endTick: 101, hpLost: 5, deaths: 1 });
    expect(res[0]!.score).toBe(-5 - SCORE_WEIGHTS.death);
  });

  it('snapshot path: a wounded member hit non-lethally in the draw batch loses exactly that hit', () => {
    const w = mk();
    const t = new OutcomeTracker();
    t.startLevel(1);
    setStates(w, { 2: 'chase' });
    enemy(w, 2).health = 20;
    // The step before the draw: track() sees the lone guard 2 (squad 2) wounded at 20 hp.
    w.tick = 100;
    t.track([], w);
    // The step at tick 100 draws the order and hits guard 2 for 5: open sees 15 hp, the snapshot says 20.
    w.tick = 101;
    const batch: SimEvent[] = [{ t: 'orderChosen', squad: 2, order: 'push' }, hurt(w, 2, 5)];
    t.open(entry(2, 100, 'push'), w);
    expect(outcomes(t.track(batch, w))).toEqual([]);
    w.tick = 100 + TTL_TICKS;
    const [o] = outcomes(t.track([], w));
    expect(o).toMatchObject({ decision: '1:2:100', reason: 'ttl', hpLost: 5, deaths: 0 });
  });

  it('playerDied closes every window; killedPlayer only for the killer squad', () => {
    const w = mk();
    const t = new OutcomeTracker();
    setStates(w, { 0: 'chase', 1: 'chase', 2: 'chase' });
    w.tick = 101;
    t.open(entry(0, 100, 'push'), w);
    t.open(entry(2, 100, 'flank'), w);
    t.track([], w);
    w.tick = 180;
    const res = outcomes(
      t.track(
        [
          { t: 'hit', target: 'player', dmg: 5, by: 2 },
          { t: 'hit', target: 'player', dmg: 12, by: 1 },
          { t: 'playerDied' },
        ],
        w,
      ),
    );
    expect(res.map((o) => [o.squad, o.reason, o.killedPlayer, o.dmgDealt, o.endTick])).toEqual([
      [0, 'playerDied', true, 12, 180],
      [2, 'playerDied', false, 5, 180],
    ]);
    expect(res[0]!.score).toBe(12 + SCORE_WEIGHTS.killPlayer);
    expect(res[1]!.score).toBe(5);
  });

  it("another squad's killing hit leaves killedPlayer false", () => {
    const w = mk();
    const t = new OutcomeTracker();
    setStates(w, { 0: 'chase', 1: 'chase', 2: 'chase' });
    w.tick = 101;
    t.open(entry(0, 100, 'push'), w);
    t.track([], w);
    w.tick = 150;
    t.track([{ t: 'hit', target: 'player', dmg: 30, by: 0 }], w);
    w.tick = 160;
    const [o] = outcomes(t.track([{ t: 'hit', target: 'player', dmg: 70, by: 2 }, { t: 'playerDied' }], w));
    expect(o).toMatchObject({ reason: 'playerDied', killedPlayer: false, dmgDealt: 30 });
  });

  it('endLevel closes every window with levelEnd and is idempotent; startLevel clears', () => {
    const w = mk();
    const t = new OutcomeTracker();
    setStates(w, { 0: 'chase', 1: 'chase', 2: 'chase' });
    w.tick = 101;
    t.open(entry(0, 100, 'push'), w);
    t.open(entry(2, 100, 'ambush'), w);
    t.track([], w);
    w.tick = 130;
    const end = t.endLevel(w);
    expect(outcomes(end).map((o) => [o.squad, o.reason, o.endTick])).toEqual([
      [0, 'levelEnd', 130],
      [2, 'levelEnd', 130],
    ]);
    expect(t.endLevel(w)).toEqual([]);

    t.startLevel(1);
    t.open(entry(0, 140, 'push'), w);
    t.startLevel(2);
    expect(t.endLevel(w)).toEqual([]);
  });

  it('a real step: the window opens on the drawn order and closes TTL ticks later', () => {
    const w = mk();
    const t = new OutcomeTracker();
    const log = new TacticsLog();
    w.player.god = true;
    setStates(w, { 0: 'chase' });
    enemy(w, 0).lastSeen = { ...w.player.pos };
    const start = w.tick;
    log.record(entry(0, start, 'push'));
    step(w, { ...IDLE, tactics: [{ squad: 0, order: { push: 1 }, aggression: [0, 1, 0] }] });
    const ev = takeEvents(w);
    log.track(ev);
    const drawn = log.recent(1)[0]!;
    expect(drawn.chosen).toBe('push');
    t.open({ ...drawn, chosen: drawn.chosen! }, w);
    const res: DecisionOutcome[] = outcomes(t.track(ev, w));
    for (let i = 1; i < TTL_TICKS + 5 && res.length === 0; i++) {
      step(w, IDLE);
      res.push(...outcomes(t.track(takeEvents(w), w)));
    }
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ decision: `0:0:${start}`, reason: 'ttl', startTick: start, endTick: start + TTL_TICKS });
  });
});

describe('OutcomeTracker.promptOfSquad (AI-PROMPT Task 4)', () => {
  it("is the prompt of the squad's latest decision this level, null before one, cleared by startLevel", () => {
    const w = mk();
    const t = new OutcomeTracker();
    t.startLevel(1);
    setStates(w, { 0: 'chase', 1: 'chase', 2: 'chase' });
    expect(t.promptOfSquad(0)).toBeNull();
    t.open(entry(0, 10, 'push', 'vT'), w);
    t.open(entry(2, 10, 'push'), w);
    expect(t.promptOfSquad(0)).toBe('vT');
    expect(t.promptOfSquad(2)).toBe(DEFAULT_PROMPT_ID);
    t.open(entry(0, 20, 'hold', 'v1'), w);
    expect(t.promptOfSquad(0)).toBe('v1');
    expect(t.promptOfSquad(1)).toBeNull();
    t.startLevel(2);
    expect(t.promptOfSquad(0)).toBeNull();
  });
});

describe('OutcomeTracker lifetimes (AI-PROMPT Task 2)', () => {
  it('a death emits a lifetime with died true, first contact and the latest prompt of its squad', () => {
    const w = mk();
    const t = new OutcomeTracker();
    w.tick = 40;
    expect(t.track([], w)).toEqual([]);
    w.tick = 50;
    setStates(w, { 1: 'alerted' });
    expect(t.track([], w)).toEqual([]);
    w.tick = 51;
    setStates(w, { 0: 'chase', 1: 'chase' });
    t.open(entry(0, 50, 'push', 'v1'), w);
    t.track([], w);
    w.tick = 60;
    t.open(entry(0, 59, 'hold', 'v2'), w);
    t.track([], w);
    w.tick = 90;
    const lt = lifetimes(t.track(kill(w, 1, 100), w));
    expect(lt).toEqual([
      { enemy: 1, kind: 'guard', squad: 0, prompt: 'v2', firstContactTick: 50, endTick: 90, died: true },
    ]);
    // Emitted once: endLevel gives guard 0 (alive, in contact) only.
    w.tick = 95;
    expect(lifetimes(t.endLevel(w))).toEqual([
      { enemy: 0, kind: 'guard', squad: 0, prompt: 'v2', firstContactTick: 51, endTick: 95, died: false },
    ]);
  });

  it('a lifetime without any decision for its squad has prompt null', () => {
    const w = mk();
    const t = new OutcomeTracker();
    w.tick = 10;
    setStates(w, { 2: 'search' });
    t.track([], w);
    w.tick = 20;
    expect(lifetimes(t.track(kill(w, 2, 100), w))).toEqual([
      { enemy: 2, kind: 'guard', squad: 2, prompt: null, firstContactTick: 10, endTick: 20, died: true },
    ]);
  });

  it('an enemy never in contact produces no record, dead or alive', () => {
    const w = mk();
    const t = new OutcomeTracker();
    w.tick = 10;
    t.track([], w);
    w.tick = 11;
    // Guard 2 is knifed from behind while standing: no contact, no record.
    expect(t.track(kill(w, 2, 100), w)).toEqual([]);
    expect(t.endLevel(w)).toEqual([]);
  });

  it('the boss and the dogs he owns are never tracked', () => {
    const w = createWorld(parseLevel(BOSS_ARENA_LEVEL), 4, DEFAULT_LOADOUT);
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    const t = new OutcomeTracker();
    boss.state = 'chase';
    w.tick = 5;
    t.track([], w);
    boss.state = 'dead';
    boss.health = 0;
    expect(t.track([{ t: 'death', enemy: boss.id }, { t: 'bossDown' }], w)).toEqual([]);
    expect(t.endLevel(w)).toEqual([]);

    const h = mk();
    const ht = new OutcomeTracker();
    enemy(h, 2).owner = 0;
    setStates(h, { 2: 'chase' });
    ht.track([], h);
    expect(ht.endLevel(h)).toEqual([]);
  });
});
