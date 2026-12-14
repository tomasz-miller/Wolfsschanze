import { describe, expect, it } from 'vitest';
import { LEVEL_1 } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { propagateNoise } from '../../src/sim/noise';
import { DOOR_NOISE_DIST, ENEMY_RADIUS, WEAPON_STATS } from '../../src/sim/tuning';
import type { Command, Enemy, SimEvent, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

// The knife lesson on LEVEL_1 (AI stage A Task 5): the player starts in the coal cellar at (1.5, 25.5) facing east,
// opens the door (5,25) and walks the 2-wide knife corridor (rows 25-26) east along row 25 to the lone sentry at
// (12.5, 25.5), who faces east, his back to the corridor. The door is 7 flood steps from his tile, beyond
// DOOR_NOISE_DIST.
const SEED = 7;
const SENTRY = { x: 12.5, y: 25.5 };
const DOOR = { x: 5, y: 25 };
/** Where the player stands to open the door: 0.5 from its west face, inside USE_RANGE. */
const DOOR_STAND_X = 4.5;
/** Knife reach to the sentry's centre: the swing's range plus his body radius. */
const KNIFE_REACH = WEAPON_STATS.knife.range + ENEMY_RADIUS;
/** Where the player strikes from: 0.9 west of the sentry's centre (actor collision stops him at 0.55). */
const STRIKE_X = SENTRY.x - 0.9;
const DOOR_OPEN_TICKS = 40;

function level1(): World {
  return createWorld(parseLevel(LEVEL_1), SEED, DEFAULT_LOADOUT);
}

function sentryOf(w: World): Enemy {
  const e = w.enemies.find((x) => x.pos.x === SENTRY.x && x.pos.y === SENTRY.y);
  if (!e) throw new Error('no sentry at (12.5, 25.5)');
  return e;
}

/** One step; the drained events are appended to `log`. */
function tick(w: World, cmd: Command, log: SimEvent[]): void {
  step(w, cmd);
  log.push(...takeEvents(w));
}

/** Walks east from the start to DOOR_STAND_X (not sneaking: the closed door keeps the steps in the cellar). */
function walkToDoor(w: World, log: SimEvent[]): void {
  for (let i = 0; w.player.pos.x < DOOR_STAND_X; i++) {
    if (i > 600) throw new Error('never reached the door');
    tick(w, { ...IDLE, forward: 1 }, log);
  }
}

/** Opens the door (5,25) standing still, then waits until it is open. */
function openDoor(w: World, log: SimEvent[]): void {
  tick(w, { ...IDLE, use: true }, log);
  for (let i = 0; i < DOOR_OPEN_TICKS; i++) tick(w, IDLE, log);
}

describe('level 1 knife lesson (sentry at the guard-room door)', () => {
  it('the scenario facts hold: start, sentry facing east, door 7 tiles west of him', () => {
    const w = level1();
    expect(w.player.pos).toEqual({ x: 1.5, y: 25.5 });
    expect(w.player.angle).toBe(0);
    const s = sentryOf(w);
    expect(s.kind).toBe('guard');
    expect(s.state).toBe('stand');
    expect(s.angle).toBe(0);
    expect(s.partner).toBeUndefined();
    expect(w.doors.find((d) => d.x === DOOR.x && d.y === DOOR.y)?.state).toBe('closed');
    // Sound from the door tile (the flood that noticeDoor runs) reaches the sentry in exactly 7 steps.
    const doorCentre = { x: DOOR.x + 0.5, y: DOOR.y + 0.5 };
    expect(propagateNoise(w, doorCentre, 6)).not.toContain(s.id);
    expect(propagateNoise(w, doorCentre, 7)).toContain(s.id);
    expect(DOOR_NOISE_DIST).toBeLessThan(7);
  });

  it('opening the door (5,25) alone leaves the sentry standing, facing east', () => {
    const w = level1();
    const s = sentryOf(w);
    const log: SimEvent[] = [];
    walkToDoor(w, log);
    openDoor(w, log);
    expect(w.doors.find((d) => d.x === DOOR.x && d.y === DOOR.y)?.state).toBe('open');
    expect(s.state).toBe('stand');
    expect(s.angle).toBe(0);
    expect(s.pos).toEqual(SENTRY);
  });

  it('sneaking from the corridor on, the player reaches the sentry unheard and knifes him in one blow', () => {
    const w = level1();
    const s = sentryOf(w);
    const log: SimEvent[] = [];
    walkToDoor(w, log);
    openDoor(w, log);
    for (let i = 0; w.player.pos.x < STRIKE_X; i++) {
      if (i > 1200) throw new Error('never reached the sentry');
      tick(w, { ...IDLE, forward: 1, sneak: true }, log);
      expect(s.state).toBe('stand');
    }
    expect(s.angle).toBe(0);
    tick(w, { ...IDLE, select: 'knife' }, log);
    expect(w.player.current).toBe('knife');
    expect(s.state).toBe('stand');
    tick(w, { ...IDLE, fire: true, firePressed: true }, log);
    expect(s.state).toBe('dead');
    expect(w.stats.kills).toBe(1);
    expect(log.some((e) => e.t === 'alert')).toBe(false);
  });

  it('without sneaking, the sentry hears the steps and turns from stand before the player is in knife reach', () => {
    const w = level1();
    const s = sentryOf(w);
    const log: SimEvent[] = [];
    walkToDoor(w, log);
    openDoor(w, log);
    let leftStandAt: number | undefined;
    for (let i = 0; w.player.pos.x < STRIKE_X; i++) {
      if (i > 600) throw new Error('never reached the sentry');
      tick(w, { ...IDLE, forward: 1 }, log);
      if (s.state !== 'stand') {
        leftStandAt = Math.hypot(w.player.pos.x - s.pos.x, w.player.pos.y - s.pos.y);
        break;
      }
    }
    expect(leftStandAt).toBeDefined();
    expect(['investigate', 'alerted']).toContain(s.state);
    expect(leftStandAt!).toBeGreaterThan(KNIFE_REACH);
  });
});
