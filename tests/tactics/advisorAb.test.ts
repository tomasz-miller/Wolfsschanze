import { describe, expect, it, vi } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import type { World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { PromptAssigner } from '../../src/tactics/ab';
import { TacticsAdvisor } from '../../src/tactics/advisor';
import type { TacticsClient } from '../../src/tactics/client';
import type { DecisionLogEntry } from '../../src/tactics/log';
import type { DecisionRequest } from '../../src/tactics/state';

// squads() never lists a squad without a living member in a real world; this injects one so the advisor's skip path
// can be reached.
const phantom = vi.hoisted(() => ({ squads: [] as number[] }));
vi.mock('../../src/sim/ai/tactics', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../src/sim/ai/tactics')>();
  return { ...mod, squads: (w: World) => [...phantom.squads, ...mod.squads(w)].sort((a, b) => a - b) };
});

// TEST_LEVEL has three lone guards (ids 0, 1, 2); in chase they are squads 0, 1 and 2.
function world(): World {
  const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
  for (const e of w.enemies) { e.state = 'chase'; e.lastSeen = { x: w.player.pos.x, y: w.player.pos.y }; }
  return w;
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function connected(assigner?: PromptAssigner) {
  const calls: { req: DecisionRequest; resolve(v: unknown): void }[] = [];
  const client: TacticsClient = {
    health: () => Promise.resolve(true),
    decide: (req) => new Promise((resolve) => calls.push({ req, resolve })),
    log: () => Promise.resolve(),
  };
  const entries: DecisionLogEntry[] = [];
  const timers = { setTimer: () => 0, clearTimer: () => undefined };
  const a = new TacticsAdvisor(client, (e) => entries.push(e), timers, assigner);
  a.enable(true);
  await flush();
  a.startLevel(1);
  expect(a.status).toBe('connected');
  return { a, calls, entries };
}

describe('TacticsAdvisor and the A/B assignment (AI-PROMPT Task 4)', () => {
  it('a squad skipped for having no living member does not take an A/B slot', async () => {
    phantom.squads = [-1];
    try {
      const assigner = new PromptAssigner(['v1', 'vT'], () => 0);
      const spy = vi.spyOn(assigner, 'versionFor');
      const { a, calls } = await connected(assigner);
      const w = world();
      w.tick = 10;
      a.tick(w);
      expect(calls).toHaveLength(1);
      expect(spy.mock.calls).toEqual([[0]]);
    } finally {
      phantom.squads = [];
    }
  });

  it('an answer parseAnswer rejects logs nothing and leaves no advice ready', async () => {
    const { a, calls, entries } = await connected();
    const w = world();
    w.tick = 10;
    a.tick(w);
    calls[0]!.resolve({ answers: { order: { probabilities: 'nonsense' } } });
    await flush();
    expect(a.take(w)).toEqual([]);
    expect(entries).toEqual([]);
    expect(a.status).toBe('connected');
  });
});
