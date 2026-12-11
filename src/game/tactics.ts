import type { Command, SquadAdvice, World } from '../sim/types';
import type { TacticsStatus } from '../tactics/client';

/** What the game needs of the TacticsAdvisor (src/tactics/advisor.ts); tests pass a fake. */
export interface AdvisorPort {
  status: TacticsStatus;
  enable(on: boolean): void;
  startLevel(epoch: number): void;
  tick(world: World): void;
  take(world: World): SquadAdvice[];
}

/** The advisor as game.ts drives it: from the Tactical AI option, on level changes and around each sim step. */
export interface TacticsHost {
  /**
   * The option's current value, on every options change and at boot. Calls `advisor.enable` only when it differs from
   * the last value passed; the advisor starts off, so an option that stays Off never reaches it (no network at all).
   */
  setEnabled(on: boolean): void;
  /** A level change (new game, continue, restart, next level, quit): the advisor starts epoch 1, 2, 3... */
  levelChanged(): void;
  /** `cmd` with the ready squad advice attached; `cmd` itself (no `tactics` key) when there is none. */
  withAdvice(cmd: Command, world: World): Command;
  /** After a sim step: lets the advisor send the requests that are due. */
  afterStep(world: World): void;
  status(): TacticsStatus;
}

export function createTacticsHost(advisor: AdvisorPort): TacticsHost {
  let enabled = false;
  let epoch = 0;
  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      advisor.enable(on);
    },
    levelChanged() {
      advisor.startLevel(++epoch);
    },
    withAdvice(cmd, world) {
      const tactics = advisor.take(world);
      return tactics.length > 0 ? { ...cmd, tactics } : cmd;
    },
    afterStep(world) {
      advisor.tick(world);
    },
    status: () => advisor.status,
  };
}
