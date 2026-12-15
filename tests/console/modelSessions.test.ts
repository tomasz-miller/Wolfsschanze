import { describe, expect, it } from 'vitest';
import { STALE_MS, initialState, reduce, type ConsoleState } from '../../src/console/model';
import { QUESTIONS, type DecisionRequest } from '../../src/tactics/state';
import type { TelemetryMessage } from '../../src/tactics/telemetry';

/**
 * Two game tabs on one channel (AI-PROMPT final review, item 2): a foreign session takes over only once the current
 * one has been silent for STALE_MS, so an idle second `?dev` tab (status every second) cannot wipe an active session.
 */

const ACTIVE = 'sess-active';
const IDLE = 'sess-idle';

const request: DecisionRequest = {
  state: {
    situation: '1 of 1 alive, player in sight.',
    members: [],
    heardShotsLast3s: 0,
    alarm: 'off',
    alarmSwitchSteps: null,
    doorsWithin8: 0,
    partnerAlive: null,
  },
  questions: QUESTIONS,
} as unknown as DecisionRequest;

const decision = (id: string, session: string): TelemetryMessage => ({
  v: 1,
  session,
  type: 'decision',
  entry: {
    decision: id,
    tick: 120,
    squad: 0,
    latencyMs: 300,
    request,
    probs: { squad: 0, order: { push: 1 }, aggression: [0, 1, 0] },
    prompt: 'v1',
    chosen: 'push',
    vanilla: [],
  },
});

const status = (session: string, playerHealth: number): TelemetryMessage =>
  ({
    v: 1,
    session,
    type: 'status',
    status: 'connected',
    arms: ['v1'],
    squads: 0,
    playerHealth,
    enemiesAlive: 0,
    enemiesTotal: session === IDLE ? 0 : 11,
    postErrors: 0,
  }) as TelemetryMessage;

describe('console sessions: takeover only after STALE_MS (AI-PROMPT final review)', () => {
  it('an idle tab sending status every second never wipes the active session', () => {
    let s: ConsoleState = initialState();
    let t = 1000;
    s = reduce(s, decision('1:0:120', ACTIVE), t);
    s = reduce(s, status(ACTIVE, 80), t);
    for (let i = 0; i < 20; i++) {
      t += 500;
      const before = s;
      s = reduce(s, status(IDLE, 0), t);
      expect(s).toBe(before);
      t += 500;
      s = reduce(s, status(ACTIVE, 80 - i), t);
    }
    expect(s.session).toBe(ACTIVE);
    expect(s.cards.map((c) => c.decision)).toEqual(['1:0:120']);
    expect(s.board.playerHealth).toBe(61);
    expect(s.lastMessageAt).toBe(t);
  });

  it('a foreign message within STALE_MS of the last one is ignored, state returned unchanged', () => {
    const s = reduce(reduce(initialState(), decision('1:0:120', ACTIVE), 1000), status(ACTIVE, 80), 2000);
    expect(reduce(s, status(IDLE, 0), 2000 + STALE_MS)).toBe(s);
    expect(reduce(s, decision('9:9:9', IDLE), 2000 + STALE_MS)).toBe(s);
  });

  it('after STALE_MS of silence the new session takes over (a reload)', () => {
    const s = reduce(reduce(initialState(), decision('1:0:120', ACTIVE), 1000), status(ACTIVE, 80), 2000);
    const after = reduce(s, status(IDLE, 0), 2000 + STALE_MS + 1);
    expect(after.session).toBe(IDLE);
    expect(after.cards).toEqual([]);
    expect(after.lastMessageAt).toBe(2000 + STALE_MS + 1);
    // From then on the old session is the foreign one.
    expect(reduce(after, status(ACTIVE, 50), 2000 + STALE_MS + 2)).toBe(after);
  });

  it('the first message of a fresh console sets the session whatever the time', () => {
    expect(reduce(initialState(), status(IDLE, 0), 0).session).toBe(IDLE);
  });
});
