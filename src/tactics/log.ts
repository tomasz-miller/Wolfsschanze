import type { Vec2 } from '../core/math';
import type { AiState, OrderId, SimEvent, SquadAdvice } from '../sim/types';
import type { DecisionRequest } from './state';

/**
 * One decision as the tactics log keeps it and dev telemetry sends it. `tick` is the world tick at which the advice
 * was handed to the game (`TacticsAdvisor.take`); `latencyMs` is wall time from send to answer. `vanilla` is what the
 * plain FSM was doing at send time: each living squad member's id, state and, with a path, its last node. `chosen` is
 * filled by `TacticsLog.track` from the matching `orderChosen` event. `prompt` is the id of the prompt version the request was built
 * with and `answer` the server's JSON before `parseAnswer` (AI-PROMPT); `TacticsAdvisor` always sets both, they are
 * optional only so entries made elsewhere need not.
 */
export interface DecisionLogEntry {
  tick: number;
  squad: number;
  latencyMs: number;
  request: DecisionRequest;
  probs: SquadAdvice;
  prompt?: string;
  answer?: unknown;
  chosen?: OrderId;
  vanilla: { id: number; state: AiState; goal?: Vec2 }[];
}

/** At most this many entries are kept. */
export const LOG_ENTRIES = 6;

/**
 * The last LOG_ENTRIES decisions and the count since page load (the F4 header under `?dev`); `track` also hands dev
 * telemetry each decision as its order is drawn. Outside the sim: it only reads the events the game drains each tick
 * and never touches the world.
 */
export class TacticsLog {
  private entries: DecisionLogEntry[] = [];
  private recorded = 0;

  /** Every decision recorded since this log was made (page load in the game; never reset, not capped). */
  get total(): number {
    return this.recorded;
  }

  /** Keeps a copy of `e`; the oldest entry goes once there are more than LOG_ENTRIES. */
  record(e: DecisionLogEntry): void {
    this.recorded++;
    this.entries.push({ ...e });
    if (this.entries.length > LOG_ENTRIES) this.entries.shift();
  }

  /**
   * Each `orderChosen` fills `chosen` on the newest entry of its squad that has none yet; other events are ignored.
   * Returns the entries that got their `chosen` in this call, in event order (the log's own objects).
   */
  track(events: readonly SimEvent[]): (DecisionLogEntry & { chosen: OrderId })[] {
    const got: (DecisionLogEntry & { chosen: OrderId })[] = [];
    for (const ev of events) {
      if (ev.t !== 'orderChosen') continue;
      for (let i = this.entries.length - 1; i >= 0; i--) {
        const e = this.entries[i]!;
        if (e.squad === ev.squad && e.chosen === undefined) {
          e.chosen = ev.order;
          got.push(e as DecisionLogEntry & { chosen: OrderId });
          break;
        }
      }
    }
    return got;
  }

  /** The newest `n` entries, oldest first. */
  recent(n = LOG_ENTRIES): readonly DecisionLogEntry[] {
    return n > 0 ? this.entries.slice(-n) : [];
  }
}
