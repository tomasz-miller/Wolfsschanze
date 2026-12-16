import type { AiState, OrderId } from '../sim/types';
import type { DecisionOutcome, Lifetime, OutcomeReason } from '../tactics/outcome';
import { PROMPTS } from '../tactics/prompts';
import type { DecisionRequest, MemberState } from '../tactics/state';
import type { TelemetryMessage, TelemetryPayload } from '../tactics/telemetry';

/**
 * A made-up but consistent dev session on Gatehouse for the console's demo mode and look gate (no game needed).
 * Epoch 1: the lone sentry (squad 0, no decision) dies; squad 2 (guards 2 and 3, the guard room) is asked with v1 and
 * squad 5 (soldier 5 and guard 6, the barracks) with v2; squad 5 kills the player at tick 1640, so the run ends 'died'.
 * Epoch 2, after the restart: one decision per squad, the arms swapped, no outcome yet. Damage, deaths and scores add
 * up as OutcomeTracker and TelemetryRecorder would send them (score = dmgDealt + 100·killedPlayer − hpLost − 50·deaths;
 * the player's 100 damage = v1 36 + v2 39 + the sentry's 25). v2 has no texts of its own yet, so both use v1's.
 */
const SESSION = 'demo';
const QUESTIONS = PROMPTS.v1.questions;

const msg = (p: TelemetryPayload): TelemetryMessage => ({ v: 1, session: SESSION, ...p });

const member = (
  kind: MemberState['kind'],
  health: number,
  state: AiState,
  tile: [number, number],
  seesPlayer: boolean,
  lastSeen: [number, number] | null,
): MemberState => ({
  kind,
  health,
  state,
  tile,
  seesPlayer,
  lastSeen,
  distanceToLastSeen: lastSeen ? Math.round(Math.hypot(lastSeen[0] - tile[0], lastSeen[1] - tile[1]) * 10) / 10 : null,
});

function request(situation: string, members: MemberState[], extra: Partial<DecisionRequest['state']>): DecisionRequest {
  return {
    state: {
      situation,
      members,
      heardShotsLast3s: 0,
      alarm: 'off',
      alarmSwitchSteps: null,
      doorsWithin8: 0,
      partnerAlive: true,
      ...extra,
    },
    questions: QUESTIONS,
  };
}

/** The decision server's JSON for these probabilities (engine output: answers, usage, qev). */
function answer(order: Partial<Record<OrderId, number>>, aggression: [number, number, number]): unknown {
  const choice = Object.entries(order).reduce((a, b) => (b[1]! > a[1]! ? b : a))[0];
  const score = aggression.indexOf(Math.max(...aggression));
  return {
    answers: {
      order: { type: 'choice', choice, probabilities: order, confidence: Math.max(...Object.values(order).map(Number)) },
      aggression: {
        type: 'score',
        score,
        legend: { '0': 'cautious', '1': 'normal', '2': 'reckless' },
        probabilities: { '0': aggression[0], '1': aggression[1], '2': aggression[2] },
        confidence: aggression[score],
      },
    },
    usage: { prompt_tokens: 486, completion_tokens: 33 },
    qev: { order: 0.88, aggression: 0.81 },
  };
}

function decision(
  epoch: number,
  squad: number,
  tick: number,
  prompt: string,
  latencyMs: number,
  req: DecisionRequest,
  order: Partial<Record<OrderId, number>>,
  aggression: [number, number, number],
  chosen: OrderId,
  vanilla: { id: number; state: AiState; goal?: { x: number; y: number } }[],
): TelemetryMessage {
  return msg({
    type: 'decision',
    entry: {
      decision: `${epoch}:${squad}:${tick}`,
      tick,
      squad,
      latencyMs,
      request: req,
      probs: { squad, order, aggression },
      prompt,
      answer: answer(order, aggression),
      chosen,
      vanilla,
    },
  });
}

/** An outcome with its score computed as `score` in outcome.ts does. */
const outcomeOf = (
  decision: string,
  squad: number,
  prompt: string,
  order: OrderId,
  startTick: number,
  endTick: number,
  reason: OutcomeReason,
  dmgDealt: number,
  killedPlayer: boolean,
  hpLost: number,
  deaths: number,
): TelemetryMessage => {
  const score = dmgDealt + 100 * (killedPlayer ? 1 : 0) - hpLost - 50 * deaths;
  const o: DecisionOutcome = { decision, squad, prompt, order, startTick, endTick, reason, dmgDealt, killedPlayer, hpLost, deaths, score };
  return msg({ type: 'outcome', outcome: o });
};

const lifetime = (l: Lifetime): TelemetryMessage => msg({ type: 'lifetime', lifetime: l });

const status = (playerHealth: number, enemiesAlive: number, squads: number): TelemetryMessage =>
  msg({
    type: 'status',
    status: 'connected',
    arms: ['v1', 'v2'],
    squads,
    playerHealth,
    enemiesAlive,
    enemiesTotal: 11,
    postErrors: 0,
  });

/** `?demo` spreads its messages over this long (ms) before the page loaded, so the cards show different times. */
export const DEMO_SPAN_MS = 60_000;

/** Arrival times (ms) for `count` demo messages: evenly spread over the `spanMs` before `now`, the last one at `now`. */
export function demoArrivals(count: number, now: number, spanMs = DEMO_SPAN_MS): number[] {
  return Array.from({ length: count }, (_, i) => (count < 2 ? now : now - (spanMs * (count - 1 - i)) / (count - 1)));
}

export const DEMO_MESSAGES: TelemetryMessage[] = [
  status(100, 11, 0),
  lifetime({ enemy: 0, kind: 'guard', squad: 0, prompt: null, firstContactTick: 300, endTick: 412, died: true }),
  status(75, 10, 0),

  // Epoch 1, squad 2 (v1): the guard room pair sees the player come in from the hub.
  decision(
    1,
    2,
    840,
    'v1',
    412,
    request(
      '2 of 2 alive, player in sight, 4 shots heard, alarm off, switch 9 steps away, 2 doors near.',
      [member('guard', 25, 'chase', [17.5, 23.5], true, [16.5, 20.5]), member('guard', 25, 'alerted', [19.5, 25.5], false, [16.5, 20.5])],
      { playerSeenAt: [16.5, 20.5], heardShotsLast3s: 4, alarmSwitchSteps: 9, doorsWithin8: 2 },
    ),
    { hold: 0.12, push: 0.46, flank: 0.24, ambush: 0.08, fallBack: 0.06, raiseAlarm: 0.04 },
    [0.18, 0.47, 0.35],
    'push',
    [
      { id: 2, state: 'chase', goal: { x: 16.5, y: 20.5 } },
      { id: 3, state: 'alerted' },
    ],
  ),
  status(64, 10, 1),

  // Epoch 1, squad 5 (v2): the barracks pair hears the fight and moves up.
  decision(
    1,
    5,
    1010,
    'v2',
    655,
    request(
      '2 of 2 alive, player out of sight, 6 shots heard, alarm off, switch 6 steps away, 1 doors near.',
      [member('soldier', 45, 'search', [6.5, 15.5], false, [12.5, 19.5]), member('guard', 25, 'search', [8.5, 13.5], false, [12.5, 19.5])],
      { heardShotsLast3s: 6, alarmSwitchSteps: 6, doorsWithin8: 1 },
    ),
    { hold: 0.08, push: 0.21, flank: 0.41, ambush: 0.17, fallBack: 0.03, raiseAlarm: 0.1 },
    [0.22, 0.51, 0.27],
    'flank',
    [
      { id: 5, state: 'search', goal: { x: 12.5, y: 19.5 } },
      { id: 6, state: 'search', goal: { x: 12.5, y: 19.5 } },
    ],
  ),
  status(64, 10, 2),
  outcomeOf('1:2:840', 2, 'v1', 'push', 840, 1200, 'ttl', 24, false, 0, 0),

  decision(
    1,
    2,
    1210,
    'v1',
    388,
    request(
      '2 of 2 alive, player in sight, 3 shots heard, alarm off, switch 9 steps away, 2 doors near.',
      [member('guard', 25, 'attack', [16.5, 22.5], true, [14.5, 20.5]), member('guard', 18, 'chase', [18.5, 22.5], true, [14.5, 20.5])],
      { playerSeenAt: [14.5, 20.5], heardShotsLast3s: 3, alarmSwitchSteps: 9, doorsWithin8: 2 },
    ),
    { hold: 0.31, push: 0.28, flank: 0.09, ambush: 0.05, fallBack: 0.22, raiseAlarm: 0.05 },
    [0.36, 0.48, 0.16],
    'hold',
    [
      { id: 2, state: 'attack' },
      { id: 3, state: 'chase', goal: { x: 14.5, y: 20.5 } },
    ],
  ),
  status(52, 10, 2),
  lifetime({ enemy: 6, kind: 'guard', squad: 5, prompt: 'v2', firstContactTick: 960, endTick: 1290, died: true }),
  lifetime({ enemy: 3, kind: 'guard', squad: 2, prompt: 'v1', firstContactTick: 780, endTick: 1330, died: true }),
  status(43, 8, 2),

  // Squad 5 asks again: its flank window closes as replaced.
  decision(
    1,
    5,
    1400,
    'v2',
    871,
    request(
      '1 of 2 alive, player in sight, 2 shots heard, alarm off, switch 4 steps away, 2 doors near.',
      [member('soldier', 45, 'chase', [10.5, 18.5], true, [13.5, 19.5])],
      { playerSeenAt: [13.5, 19.5], heardShotsLast3s: 2, alarmSwitchSteps: 4, doorsWithin8: 2, partnerAlive: false },
    ),
    { hold: 0.09, push: 0.14, flank: 0.06, ambush: 0.52, fallBack: 0.11, raiseAlarm: 0.08 },
    [0.12, 0.33, 0.55],
    'ambush',
    [{ id: 5, state: 'chase', goal: { x: 13.5, y: 19.5 } }],
  ),
  outcomeOf('1:5:1010', 5, 'v2', 'flank', 1010, 1400, 'replaced', 8, false, 25, 1),
  status(31, 8, 2),
  outcomeOf('1:2:1210', 2, 'v1', 'hold', 1210, 1570, 'ttl', 12, false, 35, 1),
  status(12, 8, 2),

  // Tick 1640: the soldier's burst kills the player; the run ends.
  outcomeOf('1:5:1400', 5, 'v2', 'ambush', 1400, 1640, 'playerDied', 31, true, 0, 0),
  lifetime({ enemy: 2, kind: 'guard', squad: 2, prompt: 'v1', firstContactTick: 780, endTick: 1640, died: false }),
  lifetime({ enemy: 5, kind: 'soldier', squad: 5, prompt: 'v2', firstContactTick: 960, endTick: 1640, died: false }),
  msg({
    type: 'run',
    run: {
      level: 'Gatehouse',
      result: 'died',
      ticks: 1640,
      playerDamageTaken: 100,
      damageByPrompt: { none: 25, v1: 36, v2: 39 },
      decisionsByPrompt: { v1: 2, v2: 2 },
    },
  }),
  status(0, 8, 0),

  // Epoch 2: the restart; this time squad 2 drew v2 and squad 5 v1.
  status(100, 11, 0),
  decision(
    2,
    2,
    905,
    'v2',
    297,
    request(
      '2 of 2 alive, player in sight, 2 shots heard, alarm off, switch 9 steps away, 2 doors near.',
      [member('guard', 25, 'chase', [18.5, 23.5], true, [16.5, 20.5]), member('guard', 25, 'chase', [19.5, 24.5], true, [16.5, 20.5])],
      { playerSeenAt: [16.5, 20.5], heardShotsLast3s: 2, alarmSwitchSteps: 9, doorsWithin8: 2 },
    ),
    { hold: 0.18, push: 0.2, flank: 0.38, ambush: 0.04, fallBack: 0.15, raiseAlarm: 0.05 },
    [0.41, 0.44, 0.15],
    'flank',
    [
      { id: 2, state: 'chase', goal: { x: 16.5, y: 20.5 } },
      { id: 3, state: 'chase', goal: { x: 16.5, y: 20.5 } },
    ],
  ),
  status(88, 11, 1),
  decision(
    2,
    5,
    1032,
    'v1',
    533,
    request(
      '2 of 2 alive, player out of sight, 5 shots heard, alarm off, switch 6 steps away, 1 doors near.',
      [member('soldier', 45, 'search', [6.5, 14.5], false, [12.5, 19.5]), member('guard', 25, 'alerted', [8.5, 13.5], false, [12.5, 19.5])],
      { heardShotsLast3s: 5, alarmSwitchSteps: 6, doorsWithin8: 1 },
    ),
    { hold: 0.1, push: 0.12, flank: 0.17, ambush: 0.11, fallBack: 0.05, raiseAlarm: 0.45 },
    [0.25, 0.5, 0.25],
    'raiseAlarm',
    [
      { id: 5, state: 'search', goal: { x: 12.5, y: 19.5 } },
      { id: 6, state: 'alerted' },
    ],
  ),
  status(84, 11, 2),
];
