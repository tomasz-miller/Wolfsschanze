import type { AiState, Enemy } from '../types';

/** Enters a state; any jam or stall bookkeeping from the previous state is dropped. */
export function setState(e: Enemy, s: AiState): void {
  e.state = s;
  e.stateTime = 0;
  e.blocked = 0;
  e.blockedBy = undefined;
  e.giveWay = 0;
  e.stall = 0;
}

/** Enters chase with no path, so the next chase tick plans one at once. */
export function startChase(e: Enemy): void {
  setState(e, 'chase');
  e.path = [];
  e.repath = 0;
}
