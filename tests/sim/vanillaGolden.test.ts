import { describe, expect, it } from 'vitest';
import { hashWorld } from '../../src/sim/hash';
import { GOLDEN_HASH, VANILLA_TICKS, runVanilla } from './vanillaRun';

describe('vanilla play golden hash', () => {
  it('vanilla LEVEL_1 run keeps its golden hash', () => {
    const run = runVanilla('level1');
    expect(run.world.tick).toBe(VANILLA_TICKS);
    // The script must reach a fight, or the hash pins nothing about combat.
    expect(run.world.stats.kills > 0 || run.sawChase).toBe(true);
    expect(hashWorld(run.world)).toBe(GOLDEN_HASH.level1);
  });

  it('vanilla TEST_LEVEL run with the alarm keeps its golden hash', () => {
    const run = runVanilla('test');
    expect(run.world.tick).toBe(VANILLA_TICKS);
    expect(run.world.stats.kills > 0 || run.sawChase).toBe(true);
    expect(run.sawAlarm).toBe(true);
    expect(hashWorld(run.world)).toBe(GOLDEN_HASH.test);
  });
});
