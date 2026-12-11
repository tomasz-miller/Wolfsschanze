import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import { drawTacticsLog } from '../../src/render/screens';
import { squadOf, squads } from '../../src/sim/ai/tactics';
import { hashWorld } from '../../src/sim/hash';
import type { SimEvent, SquadAdvice, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { TacticsLog, formatLogLines, type DecisionLogEntry } from '../../src/tactics/log';
import { buildRequest } from '../../src/tactics/state';
import { runVanilla } from '../sim/vanillaRun';

const request = buildRequest(createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT), 0);

function entry(over: Partial<DecisionLogEntry> = {}): DecisionLogEntry {
  return {
    tick: 1234,
    squad: 3,
    latencyMs: 140.4,
    request,
    probs: {
      squad: 3,
      order: { hold: 0.42, push: 0.1, flank: 0.2, ambush: 0.08, fallBack: 0.1, raiseAlarm: 0.1 },
      aggression: [0.2, 0.5, 0.3],
    },
    vanilla: [
      { id: 3, state: 'chase', goal: { x: 12.5, y: 7.5 } },
      { id: 4, state: 'search' },
    ],
    ...over,
  };
}

const ASCII = /^[\x20-\x7e]*$/;

function expectWithinLimits(lines: string[]): void {
  expect(lines.length).toBeLessThanOrEqual(3);
  for (const l of lines) {
    expect(l.length).toBeLessThanOrEqual(52);
    expect(l).toMatch(ASCII);
  }
}

describe('formatLogLines', () => {
  it('formatLogLines shows probabilities, choice and vanilla states', () => {
    const lines = formatLogLines(entry({ chosen: 'flank' }));
    expect(lines).toEqual(['t1234 s3 140ms > flank', 'ho42 pu10 fl20 am08 fb10 ra10 ag20/50/30', 'fsm 3 chase>12,7  4 search']);
    expectWithinLimits(lines);
  });

  it("shows '-' while the choice is unknown, '--' for a missing order and caps 1 at 99", () => {
    const lines = formatLogLines(entry({ probs: { squad: 3, order: { push: 1 }, aggression: [0, 1, 0] }, vanilla: [] }));
    expect(lines).toEqual(['t1234 s3 140ms > -', 'ho-- pu99 fl-- am-- fb-- ra-- ag00/99/00', 'fsm -']);
  });

  it('stays within 3 ASCII lines of 52 characters for the widest entry', () => {
    const wide = entry({
      tick: 9_999_999,
      squad: 99,
      latencyMs: 99_999,
      chosen: 'raiseAlarm',
      vanilla: [
        { id: 99, state: 'runToAlarm', goal: { x: 63.5, y: 63.5 } },
        { id: 100, state: 'runToAlarm', goal: { x: 63.5, y: 63.5 } },
        { id: 101, state: 'runToAlarm', goal: { x: 63.5, y: 63.5 } },
      ],
    });
    expectWithinLimits(formatLogLines(wide));
  });
});

describe('TacticsLog', () => {
  it('keeps the newest 6 entries, oldest first', () => {
    const log = new TacticsLog();
    for (let t = 0; t < 8; t++) log.record(entry({ tick: t }));
    expect(log.recent().map((e) => e.tick)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(log.recent(3).map((e) => e.tick)).toEqual([5, 6, 7]);
  });

  it("track fills chosen on the right squad's newest open entry and ignores other events", () => {
    const log = new TacticsLog();
    log.record(entry({ tick: 10, squad: 1 }));
    log.record(entry({ tick: 11, squad: 2 }));
    log.record(entry({ tick: 12, squad: 1 }));
    const events: SimEvent[] = [{ t: 'alarm' }, { t: 'orderChosen', squad: 7, order: 'push' }, { t: 'orderChosen', squad: 1, order: 'flank' }];
    log.track(events);
    expect(log.recent().map((e) => [e.tick, e.chosen])).toEqual([
      [10, undefined],
      [11, undefined],
      [12, 'flank'],
    ]);
  });
});

describe('the decision log and the sim', () => {
  it('the log never changes the world hash', () => {
    const advice = (world: World, tick: number): SquadAdvice[] | undefined =>
      tick % 60 === 30
        ? squads(world).map((squad) => ({ squad, order: { push: 0.5, flank: 0.3, hold: 0.2 }, aggression: [0.2, 0.5, 0.3] }))
        : undefined;
    const plain = hashWorld(runVanilla('test', { tactics: advice }).world);

    const log = new TacticsLog();
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    let recorded = 0;
    const logged = runVanilla('test', {
      tactics: (world, tick) => {
        const out = advice(world, tick);
        for (const a of out ?? []) {
          const vanilla = world.enemies
            .filter((e) => e.state !== 'dead' && e.kind !== 'boss' && squadOf(world, e) === a.squad)
            .map((e) => ({ id: e.id, state: e.state, goal: e.path[e.path.length - 1] }));
          log.record({ tick: world.tick, squad: a.squad, latencyMs: 50, request: buildRequest(world, a.squad), probs: a, vanilla });
          recorded++;
        }
        return out;
      },
      onEvents: (events) => {
        log.track(events);
        for (const e of log.recent()) formatLogLines(e);
        drawTacticsLog(fb, log.recent());
      },
    });
    expect(recorded).toBeGreaterThan(0);
    expect(log.recent().some((e) => e.chosen !== undefined)).toBe(true);
    expect(hashWorld(logged.world)).toBe(plain);
  });
});
