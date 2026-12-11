import type { Vec2 } from '../core/math';
import type { AiState, OrderId, SquadAdvice } from '../sim/types';
import type { DecisionRequest } from './state';

/**
 * One decision as the tactics log shows it (Task 7 adds the formatting). `tick` is the world tick at which the advice
 * was handed to the game (`TacticsAdvisor.take`); `latencyMs` is wall time from send to answer. `vanilla` is what the
 * plain FSM was doing at send time: each living squad member's id, state and, with a path, its last node. `chosen` is
 * filled by Task 7 from the matching `orderChosen` event.
 */
export interface DecisionLogEntry {
  tick: number;
  squad: number;
  latencyMs: number;
  request: DecisionRequest;
  probs: SquadAdvice;
  chosen?: OrderId;
  vanilla: { id: number; state: AiState; goal?: Vec2 }[];
}
