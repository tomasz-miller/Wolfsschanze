import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import type { World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { DEFAULT_PROMPT_ID, PROMPTS, type PromptVersion, questionsFor } from '../../src/tactics/prompts';
import { QUESTIONS, buildRequest, feasibleOrders, type SquadState } from '../../src/tactics/state';

// TEST_LEVEL has three lone guards (ids 0, 1, 2); in chase they are squads 0, 1 and 2.
function world(): World {
  const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
  for (const e of w.enemies) e.state = 'chase';
  return w;
}

describe('prompt versions (AI-PROMPT Task 1)', () => {
  it('v1 is the default and QUESTIONS is its questions', () => {
    expect(DEFAULT_PROMPT_ID).toBe('v1');
    expect(PROMPTS.v1.id).toBe('v1');
    expect(PROMPTS[DEFAULT_PROMPT_ID]).toBe(PROMPTS.v1);
    expect(QUESTIONS).toBe(PROMPTS.v1.questions);
  });

  it('buildRequest without a prompt equals buildRequest with v1', () => {
    const w = world();
    w.alarm.active = true;
    w.enemies[1]!.lastSeen = { x: 9.5, y: 2.5 };
    w.enemies[2]!.state = 'dead';
    for (const squad of [0, 1, 2, 99]) {
      const plain = buildRequest(w, squad);
      const v1 = buildRequest(w, squad, PROMPTS.v1);
      expect(v1).toEqual(plain);
      expect(v1.questions).toBe(plain.questions);
    }
  });

  it("buildRequest uses the given prompt's situation and questions", () => {
    const w = world();
    const seen: { s: Omit<SquadState, 'situation'>; total: number }[] = [];
    const questions: PromptVersion['questions'] = {
      order: { ...PROMPTS.v1.questions.order, instructions: 'Test order.' },
      aggression: { ...PROMPTS.v1.questions.aggression, instructions: 'Test aggression.' },
    };
    const test: PromptVersion = {
      id: 'test',
      situation: (s, total) => {
        seen.push({ s, total });
        return `test ${s.members.length}/${total}`;
      },
      questions,
    };

    const req = buildRequest(w, 1, test);
    expect(req.state.situation).toBe('test 1/1');
    expect(req.questions).toBe(questionsFor(questions, feasibleOrders(w, 1)));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.s).not.toHaveProperty('situation');
    const { situation: _, ...rest } = buildRequest(w, 1).state;
    expect(seen[0]!.s).toEqual(rest);
    // Everything but the situation text is the same as with v1.
    expect({ ...req.state, situation: '' }).toEqual({ ...buildRequest(w, 1).state, situation: '' });
  });
});
