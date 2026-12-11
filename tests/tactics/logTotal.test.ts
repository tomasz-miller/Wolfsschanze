import { describe, expect, it } from 'vitest';
import { LOG_ENTRIES, TacticsLog, type DecisionLogEntry } from '../../src/tactics/log';
import type { SimEvent } from '../../src/sim/types';
import type { DecisionRequest } from '../../src/tactics/state';

function entry(tick: number): DecisionLogEntry {
  return {
    tick,
    squad: 1,
    latencyMs: 10,
    request: {} as DecisionRequest,
    probs: { squad: 1, order: { hold: 1 }, aggression: [0, 1, 0] },
    vanilla: [],
  };
}

describe('TacticsLog.total', () => {
  it('counts every recorded decision, past the entry cap', () => {
    const log = new TacticsLog();
    expect(log.total).toBe(0);
    for (let t = 0; t < LOG_ENTRIES + 4; t++) log.record(entry(t));
    expect(log.total).toBe(LOG_ENTRIES + 4);
    expect(log.recent()).toHaveLength(LOG_ENTRIES);
  });

  it('track does not change it', () => {
    const log = new TacticsLog();
    log.record(entry(1));
    const chosen: SimEvent = { t: 'orderChosen', squad: 1, order: 'hold' };
    log.track([chosen]);
    expect(log.total).toBe(1);
  });
});
