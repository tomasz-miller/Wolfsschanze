import { describe, expect, it } from 'vitest';
import { createTacticsHost, type AdvisorPort } from '../../src/game/tactics';
import type { Command, SquadAdvice, World } from '../../src/sim/types';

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
