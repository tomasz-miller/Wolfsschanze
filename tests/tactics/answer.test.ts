import { describe, expect, it } from 'vitest';
import { parseAnswer } from '../../src/tactics/answer';

/** An answer as the decision server returns it (engine output: answers, usage, qev). */
function serverAnswer(): Record<string, unknown> {
  return {
    answers: {
      order: {
        type: 'choice',
        choice: 'flank',
        probabilities: { hold: 0.05, push: 0.2, flank: 0.5, ambush: 0.1, fallBack: 0.1, raiseAlarm: 0.05 },
        confidence: 0.5,
      },
      aggression: {
        type: 'score',
        score: 1,
        legend: { '0': 'cautious', '1': 'normal', '2': 'reckless' },
        probabilities: { '0': 0.2, '1': 0.5, '2': 0.3 },
        confidence: 0.5,
      },
    },
    usage: { prompt_tokens: 480, completion_tokens: 33 },
    qev: { order: 0.9, aggression: 0.8 },
  };
}

type Mutable = { answers: { order: { probabilities: Record<string, unknown> }; aggression: { probabilities: Record<string, unknown> } } };
const withOrder = (probs: Record<string, unknown>): unknown => {
  const a = serverAnswer() as unknown as Mutable;
  a.answers.order.probabilities = probs;
  return a;
};
const withAggression = (probs: Record<string, unknown>): unknown => {
  const a = serverAnswer() as unknown as Mutable;
  a.answers.aggression.probabilities = probs;
  return a;
};

describe('decision answer (Task 4)', () => {
  it("parseAnswer accepts the server's answer shape", () => {
    expect(parseAnswer(serverAnswer(), 3)).toEqual({
      squad: 3,
      order: { hold: 0.05, push: 0.2, flank: 0.5, ambush: 0.1, fallBack: 0.1, raiseAlarm: 0.05 },
      aggression: [0.2, 0.5, 0.3],
    });
    // Parsed from the wire, too.
    expect(parseAnswer(JSON.parse(JSON.stringify(serverAnswer())), 0)?.aggression).toEqual([0.2, 0.5, 0.3]);
  });

  it('parseAnswer keeps a partial order and does not renormalise', () => {
    expect(parseAnswer(withOrder({ push: 0.25, ambush: 0.25 }), 1)?.order).toEqual({ push: 0.25, ambush: 0.25 });
    expect(parseAnswer(withOrder({ hold: 0, push: 1 }), 1)?.order).toEqual({ hold: 0, push: 1 });
  });

  it('parseAnswer drops unknown extra order keys', () => {
    const advice = parseAnswer(withOrder({ push: 0.6, charge: 0.3, hold: 0.1 }), 2);
    expect(advice?.order).toEqual({ push: 0.6, hold: 0.1 });
    expect(Object.keys(advice!.order)).not.toContain('charge');
  });

  it('parseAnswer rejects NaN, missing questions, HTML and empty objects', () => {
    const bad: unknown[] = [
      undefined,
      null,
      0,
      'ok',
      '<!DOCTYPE html><html><body>502 Bad Gateway</body></html>',
      [],
      {},
      { answers: null },
      { answers: {} },
      { answers: { order: serverAnswer().answers } },
      withOrder({ hold: Number.NaN, push: 0.5 }),
      withOrder({ hold: Number.POSITIVE_INFINITY }),
      withOrder({ hold: -0.1, push: 0.5 }),
      withOrder({ hold: '0.5' }),
      withOrder({ hold: null }),
      withOrder({}),
      withOrder({ charge: 0.7, retreat: 0.3 }),
      withAggression({ '0': 0.5, '1': 0.5 }),
      withAggression({ '0': 0.2, '1': Number.NaN, '2': 0.3 }),
      withAggression({}),
    ];
    // Questions missing one by one, and probabilities that are not an object.
    for (const q of ['order', 'aggression'] as const) {
      const a = serverAnswer() as { answers: Record<string, unknown> };
      delete a.answers[q];
      bad.push(a);
      const b = serverAnswer() as { answers: Record<string, { probabilities?: unknown }> };
      delete b.answers[q]!.probabilities;
      bad.push(b);
      const c = serverAnswer() as { answers: Record<string, { probabilities?: unknown }> };
      c.answers[q]!.probabilities = [0.2, 0.5, 0.3];
      bad.push(c);
    }
    for (const json of bad) expect(parseAnswer(json, 0), JSON.stringify(json) ?? String(json)).toBeNull();
  });

  it('parseAnswer rejects a probability above 1', () => {
    expect(parseAnswer(withOrder({ hold: 1.2 }), 0)).toBeNull();
    expect(parseAnswer(withAggression({ '0': 0.1, '1': 1.5, '2': 0.1 }), 0)).toBeNull();
  });
});
