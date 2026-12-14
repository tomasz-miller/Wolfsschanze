import type { Vec2 } from '../core/math';
import type { AiState, OrderId, SimEvent, SquadAdvice } from '../sim/types';
import type { DecisionRequest } from './state';

/**
 * One decision as the tactics log shows it (Task 7 adds the formatting). `tick` is the world tick at which the advice
 * was handed to the game (`TacticsAdvisor.take`); `latencyMs` is wall time from send to answer. `vanilla` is what the
 * plain FSM was doing at send time: each living squad member's id, state and, with a path, its last node. `chosen` is
 * filled by Task 7 from the matching `orderChosen` event. `prompt` is the id of the prompt version the request was built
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

/** At most this many entries are kept and drawn. */
export const LOG_ENTRIES = 6;
/** Each formatted line is at most this many characters (52 x 6 px fits the 320 px view from x 2). */
export const LOG_LINE_MAX = 52;

/** Two-letter order labels, in ORDER_IDS order (sim/ai/tactics.ts). */
const ORDER_LABELS: readonly (readonly [OrderId, string])[] = [
  ['hold', 'ho'],
  ['push', 'pu'],
  ['flank', 'fl'],
  ['ambush', 'am'],
  ['fallBack', 'fb'],
  ['raiseAlarm', 'ra'],
];

/** A probability as two digits of percent, 1 capped at 99; '--' when missing or not a finite number. */
function pct(p: number | undefined): string {
  if (typeof p !== 'number' || !Number.isFinite(p)) return '--';
  return String(Math.min(99, Math.max(0, Math.round(p * 100)))).padStart(2, '0');
}

function clip(s: string): string {
  return s.length <= LOG_LINE_MAX ? s : `${s.slice(0, LOG_LINE_MAX - 1)}+`;
}

/**
 * The entry as three ASCII lines of at most LOG_LINE_MAX characters:
 * `t<tick> s<squad> <latency>ms > <chosen or ->`, the six order and three aggression probabilities in percent
 * (`ho42 pu10 fl20 am08 fb10 ra10 ag20/50/30`), and what the plain FSM was doing (`fsm 3 chase>12,7  4 search`: id,
 * state and the goal tile of its path, if any; `fsm -` with no living member).
 */
export function formatLogLines(e: DecisionLogEntry): string[] {
  const head = `t${e.tick} s${e.squad} ${Math.round(e.latencyMs)}ms > ${e.chosen ?? '-'}`;
  const orders = ORDER_LABELS.map(([id, label]) => `${label}${pct(e.probs.order[id])}`).join(' ');
  const probs = `${orders} ag${e.probs.aggression.map(pct).join('/')}`;
  const members = e.vanilla.map((m) =>
    m.goal ? `${m.id} ${m.state}>${Math.floor(m.goal.x)},${Math.floor(m.goal.y)}` : `${m.id} ${m.state}`,
  );
  const fsm = `fsm ${members.length > 0 ? members.join('  ') : '-'}`;
  return [head, probs, fsm].map(clip);
}

/**
 * The last LOG_ENTRIES decisions, for the dev overlay (F4 under `?dev`). Outside the sim: it only reads the events the
 * game drains each tick and never touches the world.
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

  /** Each `orderChosen` fills `chosen` on the newest entry of its squad that has none yet; other events are ignored. */
  track(events: readonly SimEvent[]): void {
    for (const ev of events) {
      if (ev.t !== 'orderChosen') continue;
      for (let i = this.entries.length - 1; i >= 0; i--) {
        const e = this.entries[i]!;
        if (e.squad === ev.squad && e.chosen === undefined) {
          e.chosen = ev.order;
          break;
        }
      }
    }
  }

  /** The newest `n` entries, oldest first. */
  recent(n = LOG_ENTRIES): readonly DecisionLogEntry[] {
    return n > 0 ? this.entries.slice(-n) : [];
  }
}
