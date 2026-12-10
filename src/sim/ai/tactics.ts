import { DT } from '../../core/fixedStep';
import { ORDER_TTL } from '../tuning';
import type { Aggression, AiState, Enemy, OrderId, SquadAdvice, World } from '../types';

export type { ActiveOrder, Aggression, OrderId, SquadAdvice } from '../types';

/** Every order, in the order the cumulative draw walks them. */
export const ORDER_IDS: readonly OrderId[] = ['hold', 'push', 'flank', 'ambush', 'fallBack', 'raiseAlarm'];

/** States in which a member is fighting; attack and pain are moments of a fight, so a pair mid-shot still counts. */
const FIGHTING: ReadonlySet<AiState> = new Set<AiState>(['alerted', 'chase', 'search', 'attack', 'pain']);

/** The boss and the dogs he releases fight on their own and never form or join a squad. */
const inSquads = (e: Enemy): boolean => e.kind !== 'boss' && e.owner === undefined;
const fighting = (e: Enemy): boolean => inSquads(e) && FIGHTING.has(e.state);

/** An alert pair is one squad named after its lower id (also after one of them died); a lone enemy is its own. */
export function squadOf(_world: World, e: Enemy): number {
  return e.partner === undefined ? e.id : Math.min(e.id, e.partner);
}

/** Ids of the squads with at least one living member in a fight, ascending. */
export function squads(world: World): number[] {
  const ids = new Set<number>();
  for (const e of world.enemies) if (fighting(e)) ids.add(squadOf(world, e));
  return [...ids].sort((a, b) => a - b);
}

const weight = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * One draw from `weights` (raw, unnormalised) with a single rng value over the cumulative distribution in index order;
 * -1 without a draw when nothing positive and finite is left.
 */
function draw(world: World, weights: number[]): number {
  let sum = 0;
  for (const w of weights) sum += w;
  if (!(sum > 0) || !Number.isFinite(sum)) return -1;
  const r = world.rng.next() * sum;
  let acc = 0;
  let last = -1;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i]! <= 0) continue;
    acc += weights[i]!;
    last = i;
    if (r < acc) return i;
  }
  return last; // rounding left r at the very top
}

/**
 * Applies the tactical model's advice (Task 2). Advice for a squad not in `squads(world)` is ignored, as is any
 * advice after the first for the same squad. Non-finite, negative and unknown order weights are dropped and the rest
 * normalised; with nothing left the advice is ignored (no rng value, no event). Otherwise one rng value draws the
 * order and, if the aggression triple is valid, one more draws the aggression (an invalid one means normal, 1).
 * Each draw emits one `orderChosen`. `hold` clears the order of the squad's fighting members; any other order is
 * given to them for ORDER_TTL seconds. Dead members and members on duty are left alone.
 */
export function applyAdvice(world: World, advice: readonly SquadAdvice[]): void {
  const open = new Set(squads(world));
  for (const a of advice) {
    if (!open.delete(a.squad)) continue;
    const pick = draw(world, ORDER_IDS.map((id) => weight(a.order?.[id])));
    if (pick < 0) continue;
    const kind = ORDER_IDS[pick]!;
    const agg = Array.isArray(a.aggression) && a.aggression.length === 3 ? draw(world, a.aggression.map(weight)) : -1;
    const aggression = (agg < 0 ? 1 : agg) as Aggression;
    const until = world.tick + Math.round(ORDER_TTL / DT);
    for (const e of world.enemies) {
      if (!fighting(e) || squadOf(world, e) !== a.squad) continue;
      if (kind === 'hold') delete e.order;
      else e.order = { kind, aggression, until };
    }
    world.events.push({ t: 'orderChosen', squad: a.squad, order: kind });
  }
}
