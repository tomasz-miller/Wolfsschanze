import { createRng } from '../../src/core/rng';
import { LEVEL_1, TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { hashWorld } from '../../src/sim/hash';
import type { Command, SimEvent, SquadAdvice, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld, step, takeEvents } from '../../src/sim/world';

/** Pinned hashes of vanilla play (no tactical advice), taken from HEAD 150a2bd before any change to the sim. */
export const GOLDEN_HASH: Record<'level1' | 'test', string> = {
  level1: 'dcc956b0',
  test: 'cde9fdcc',
};

export const VANILLA_TICKS = 3600;
const SEED = 7;
const CMD_SEED = 20261203;

export interface VanillaRun {
  world: World;
  /** Some enemy was in `chase` after any tick. */
  sawChase: boolean;
  /** `world.alarm.active` was true after any tick. */
  sawAlarm: boolean;
}

/**
 * Fixed command script: an opening that walks east (opening doors, firing steadily) so the shots alert the first
 * enemies, then a seeded random mix of moves, turns, shots and `use`. Deterministic: own seeded Rng, no Math.random.
 */
function* commands(which: 'level1' | 'test'): Generator<Command> {
  const r = createRng(CMD_SEED);
  const opening = which === 'level1' ? 900 : 300;
  for (let i = 0; ; i++) {
    if (i < opening) {
      yield { forward: i % 40 < 30 ? 1 : 0, strafe: 0, turn: 0, fire: true, firePressed: i % 8 === 0, use: i % 20 === 0 };
    } else {
      const pick = (): -1 | 0 | 1 => (Math.floor(r.next() * 3) - 1) as -1 | 0 | 1;
      const fire = r.next() < 0.3;
      yield { forward: pick(), strafe: pick(), turn: (r.next() - 0.5) * 0.2, fire, firePressed: fire && r.next() < 0.5, use: r.next() < 0.1 };
    }
  }
}

export interface VanillaOptions {
  /** Called before every step; its result goes into the command as `tactics` (the field is set even when undefined). */
  tactics?: (world: World, tick: number) => SquadAdvice[] | undefined;
  /** Called after every step with the tick's drained events (the one array `takeEvents` returned). */
  onEvents?: (events: SimEvent[], world: World) => void;
}

export function runVanilla(which: 'level1' | 'test', opts: VanillaOptions = {}): VanillaRun {
  const world = createWorld(parseLevel(which === 'level1' ? LEVEL_1 : TEST_LEVEL), SEED, DEFAULT_LOADOUT);
  // God mode keeps the player alive for all ticks, so the whole script runs.
  world.player.god = true;
  const cmds = commands(which);
  let sawChase = false;
  let sawAlarm = false;
  for (let i = 0; i < VANILLA_TICKS; i++) {
    const cmd = cmds.next().value as Command;
    step(world, opts.tactics ? { ...cmd, tactics: opts.tactics(world, i) } : cmd);
    const events = takeEvents(world);
    opts.onEvents?.(events, world);
    if (world.enemies.some((e) => e.state === 'chase')) sawChase = true;
    if (world.alarm.active) sawAlarm = true;
  }
  return { world, sawChase, sawAlarm };
}

export function vanillaHash(which: 'level1' | 'test'): string {
  return hashWorld(runVanilla(which).world);
}
