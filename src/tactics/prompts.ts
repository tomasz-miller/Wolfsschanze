import { ORDER_IDS } from '../sim/ai/tactics';
import type { OrderId } from '../sim/types';
import type { DecisionQuestion, SquadState } from './state';

/**
 * One version of the text the decision model reads (AI-PROMPT): the situation summary and the two questions. The state
 * fields are the same for every version; only these texts differ, so versions can be compared A/B per squad.
 */
export interface PromptVersion {
  id: string;
  /** A short English summary of `s`; `total` is the squad's size including dead members. */
  situation(s: Omit<SquadState, 'situation'>, total: number): string;
  questions: Record<'order' | 'aggression', DecisionQuestion>;
}

/**
 * v1: the text before prompt versions existed, bit for bit (tools/tactics-server/fixtures/*.json pin it).
 * `order.criteria` keys are ORDER_IDS in that order (sim/ai/tactics.ts); `aggression.criteria` are levels 0 cautious,
 * 1 normal, 2 reckless.
 */
const V1: PromptVersion = {
  id: 'v1',
  situation(s, total) {
    if (s.members.length === 0) return 'No member alive.';
    const parts = [
      `${s.members.length} of ${total} alive`,
      s.playerSeenAt ? 'player in sight' : s.members.some((m) => m.lastSeen) ? 'player out of sight' : 'player never seen',
      `${s.heardShotsLast3s} shots heard`,
      `alarm ${s.alarm}`,
    ];
    if (s.alarmSwitchSteps !== null) parts.push(`switch ${s.alarmSwitchSteps} steps away`);
    parts.push(`${s.doorsWithin8} doors near`);
    return `${parts.join(', ')}.`;
  },
  questions: {
    order: {
      type: 'choice',
      instructions: 'Choose the squad order for the next few seconds of the gunfight.',
      criteria: {
        hold: 'Keep fighting as now: chase, shoot, search.',
        push: 'Close in on the player and press the attack.',
        flank: "Circle round to the player's last known spot from another side.",
        ambush: 'Wait beside the nearest door and shoot whoever comes through.',
        fallBack: 'Pull back to the partner or post and keep distance.',
        raiseAlarm: 'Run to the alarm switch and raise the alarm.',
      },
    },
    aggression: {
      type: 'score',
      instructions: 'How much risk the squad should take.',
      criteria: ['Cautious: keep distance, stay alive.', 'Normal: fight steadily.', 'Reckless: get close, ignore losses.'],
    },
  },
};

/** Every prompt version, by id. */
export const PROMPTS = { v1: V1 } as const satisfies Readonly<Record<string, PromptVersion>>;

/** The version used without an A/B assignment. */
export const DEFAULT_PROMPT_ID = 'v1';

type Questions = PromptVersion['questions'];

/** Filtered questions per version's questions object and order subset, so equal subsets give the same object. */
const subsets = new WeakMap<Questions, Map<string, Questions>>();

/**
 * `questions` with the order question's criteria cut down to `orders` (AI-PROMPT Task 6b), keys in ORDER_IDS order and
 * texts as the version wrote them, so every version offers the same subset. With every order feasible it returns
 * `questions` itself; otherwise one cached object per subset. Never changes `questions`.
 */
export function questionsFor(questions: Questions, orders: readonly OrderId[]): Questions {
  const order = questions.order;
  if (order.type !== 'choice' || ORDER_IDS.every((id) => orders.includes(id))) return questions;
  const keep = ORDER_IDS.filter((id) => orders.includes(id));
  const key = keep.join(',');
  let cache = subsets.get(questions);
  if (!cache) subsets.set(questions, (cache = new Map()));
  let out = cache.get(key);
  if (!out) {
    const criteria: Partial<Record<OrderId, string>> = {};
    for (const id of keep) if (Object.hasOwn(order.criteria, id)) criteria[id] = order.criteria[id];
    out = { ...questions, order: { ...order, criteria } };
    cache.set(key, out);
  }
  return out;
}
