import { ORDER_IDS } from '../sim/ai/tactics';
import type { OrderId, SquadAdvice } from '../sim/types';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isProb = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

/** `json[key].probabilities` when both are plain objects and every value in it is a probability; else undefined. */
function probabilities(answers: Obj, key: string): Obj | undefined {
  const q = answers[key];
  if (!isObj(q)) return undefined;
  const p = q['probabilities'];
  if (!isObj(p) || !Object.values(p).every(isProb)) return undefined;
  return p;
}

/**
 * Turns the decision server's answer (`{ answers: { order: { probabilities }, aggression: { probabilities } }, ... }`)
 * into advice for `squad`. Null when the answer is not an object, a question or its probabilities are missing, any
 * probability (unknown keys included) is not a finite number in [0, 1], no known order is given, or aggression lacks
 * "0", "1" or "2". Unknown order keys are dropped; missing known ones stay missing. Nothing is renormalised:
 * applyAdvice (sim) does that.
 */
export function parseAnswer(json: unknown, squad: number): SquadAdvice | null {
  if (!isObj(json) || !isObj(json['answers'])) return null;
  const order = probabilities(json['answers'], 'order');
  const aggr = probabilities(json['answers'], 'aggression');
  if (!order || !aggr) return null;

  const out: Partial<Record<OrderId, number>> = {};
  for (const id of ORDER_IDS) if (Object.hasOwn(order, id)) out[id] = order[id] as number;
  if (Object.keys(out).length === 0) return null;

  const levels = ['0', '1', '2'].map((k) => (Object.hasOwn(aggr, k) ? (aggr[k] as number) : undefined));
  if (levels.some((v) => v === undefined)) return null;
  return { squad, order: out, aggression: levels as [number, number, number] };
}
