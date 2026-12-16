import { describe, expect, it } from 'vitest';
import { DT } from '../../src/core/fixedStep';
import { createTacticsHost, type AdvisorPort } from '../../src/game/tactics';
import { hashWorld } from '../../src/sim/hash';
import type { Command, SquadAdvice, World } from '../../src/sim/types';
import { IDLE } from '../../src/sim/world';
import { TacticsAdvisor, type AdvisorClock } from '../../src/tactics/advisor';
import { HttpStatusError, type TacticsClient } from '../../src/tactics/client';
import { GOLDEN_HASH, runVanillaAsync } from '../sim/vanillaRun';

const WORLD = { tick: 7 } as unknown as World;
const CMD: Command = { forward: 1, strafe: 0, turn: 0, fire: false, use: false };
const ADVICE: SquadAdvice = { squad: 0, order: { push: 1 }, aggression: [0, 1, 0] };

function fake(advice: SquadAdvice[] = []) {
  const calls = { enable: [] as boolean[], startLevel: [] as number[], tick: 0, take: 0 };
  const advisor: AdvisorPort = {
    status: 'off',
    enable: (on) => void calls.enable.push(on),
    startLevel: (epoch) => void calls.startLevel.push(epoch),
    tick: () => void calls.tick++,
    take: () => {
      calls.take++;
      return advice;
    },
  };
  return { advisor, calls };
}

describe('tactics host', () => {
  it('level change starts a new advisor epoch', () => {
    const { advisor, calls } = fake();
    const host = createTacticsHost(advisor);
    host.levelChanged();
    host.levelChanged();
    host.levelChanged();
    expect(calls.startLevel).toEqual([1, 2, 3]);
  });

  it('enable is called only when the option changes', () => {
    const { advisor, calls } = fake();
    const host = createTacticsHost(advisor);
    // Off at boot and on every later options change that leaves it Off: never touches the advisor (no probe).
    host.setEnabled(false);
    host.setEnabled(false);
    expect(calls.enable).toEqual([]);
    host.setEnabled(true);
    host.setEnabled(true);
    host.setEnabled(false);
    host.setEnabled(false);
    host.setEnabled(true);
    expect(calls.enable).toEqual([true, false, true]);
  });

  it('advice is attached only when there is some', () => {
    const none = createTacticsHost(fake([]).advisor);
    const same = none.withAdvice(CMD, WORLD);
    expect(same).toBe(CMD);
    expect('tactics' in same).toBe(false);

    const some = createTacticsHost(fake([ADVICE]).advisor);
    const withIt = some.withAdvice(CMD, WORLD);
    expect(withIt).toEqual({ ...CMD, tactics: [ADVICE] });
    expect('tactics' in CMD).toBe(false);
  });

  it('afterStep ticks the advisor and status reads it', () => {
    const { advisor, calls } = fake();
    const host = createTacticsHost(advisor);
    host.afterStep(WORLD);
    expect(calls.tick).toBe(1);
    expect(host.status()).toBe('off');
    advisor.status = 'connected';
    expect(host.status()).toBe('connected');
  });
});

describe('tactics host with a real advisor and no working server (spec criterion 1)', () => {
  /** Wall time and timers the test moves by hand: one sim tick of wall time between ticks. */
  function manualClock() {
    let now = 0;
    let timers: { at: number; fn: () => void }[] = [];
    const clock: AdvisorClock = {
      now: () => now,
      setTimer: (fn, ms) => {
        const t = { at: now + ms, fn };
        timers.push(t);
        return t;
      },
      clearTimer: (h) => {
        timers = timers.filter((t) => t !== h);
      },
    };
    const advance = (ms: number): void => {
      now += ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
        if (!due) return;
        timers = timers.filter((t) => t !== due);
        due.fn();
      }
    };
    return { clock, advance };
  }

  /**
   * Lets every pending promise callback run: microtasks drain before the next macrotask, here a message on a fresh
   * MessageChannel (a setTimeout of 0 waits about 1 ms, too slow for 3600 ticks).
   */
  const flush = (): Promise<void> =>
    new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });

  const decideFor: Record<string, TacticsClient['decide']> = {
    'rejects (network error)': () => Promise.reject(new TypeError('Failed to fetch')),
    'hangs until aborted': (_req, signal) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    'answers 503': () => Promise.reject(new HttpStatusError(503)),
  };

  for (const [name, decide] of Object.entries(decideFor)) {
    it(`a server that ${name} leaves LEVEL_1 play identical to vanilla`, async () => {
      let decides = 0;
      const client: TacticsClient = {
        health: async () => true,
        permission: async () => 'granted',
        decide: (req, signal) => {
          decides++;
          return decide(req, signal);
        },
        log: async () => {},
      };
      const { clock, advance } = manualClock();
      const advisor = new TacticsAdvisor(client, undefined, clock);
      const host = createTacticsHost(advisor);
      host.setEnabled(true);
      host.levelChanged();
      await flush();
      expect(host.status()).toBe('connected');
      const run = await runVanillaAsync(
        'level1',
        { tactics: (world) => host.withAdvice(IDLE, world).tactics, onEvents: (_events, world) => host.afterStep(world) },
        async () => {
          advance(DT * 1000);
          await flush();
        },
      );
      // The advisor did ask, so the run exercised the failure path, and nothing reached the sim.
      expect(decides).toBeGreaterThan(0);
      expect(hashWorld(run.world)).toBe(GOLDEN_HASH.level1);
    });
  }
});
