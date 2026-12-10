import { describe, expect, it } from 'vitest';
import { angleTo } from '../../src/core/math';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { propagateNoise } from '../../src/sim/noise';
import { NOISE_MAX_DIST, REACTION } from '../../src/sim/tuning';
import type { Command, Loadout, SimEvent, World } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const FIRE: Command = { ...IDLE, fire: true };
const KNIFE: Loadout = { health: 100, ammo: 16, weapons: ['knife', 'pistol'], current: 'knife' };

const HALL = ['############', '#..........#', '#..........#', '#..........#', '############'];
// Two rooms joined by an unlocked door at (6,2).
const ROOMS = ['#############', '#.....#.....#', '#.....D.....#', '#.....#.....#', '#############'];
// A 31-tile corridor.
const LONG = ['#################################', '#...............................#', '#################################'];
// A winding corridor: the far end is 6 tiles away in a straight line but 26 tiles away along the corridor.
const WINDING = [
  '###############',
  '#.............#',
  '#############.#',
  '#.............#',
  '#.#############',
  '#.............#',
  '###############',
];

function mk(grid: string[], objects: LevelObject[], player = { x: 1, y: 2 }, loadout: Loadout = DEFAULT_LOADOUT, seed = 5): World {
  return createWorld(parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'E' } }), seed, loadout);
}

const guard = (x: number, y: number, facing: 'N' | 'E' | 'S' | 'W' = 'E'): LevelObject => ({ type: 'enemy', kind: 'guard', x, y, facing });

function run(w: World, n: number, cmd: Command = IDLE): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

describe('noise propagation', () => {
  it('noise reaches same room', () => {
    const w = mk(HALL, [guard(9.5, 1.5), guard(8.5, 3.5)]);
    expect(propagateNoise(w, w.player.pos)).toEqual([0, 1]);
  });

  it('noise blocked by closed door', () => {
    const w = mk(ROOMS, [guard(10.5, 2.5)]);
    expect(propagateNoise(w, w.player.pos)).toEqual([]);
    // A closing door blocks even while it is still almost fully open.
    const d = w.doors[0]!;
    d.open = 1;
    d.state = 'closing';
    expect(propagateNoise(w, w.player.pos)).toEqual([]);
    // So does an opening door that is not yet passable.
    d.open = 0.5;
    d.state = 'opening';
    expect(propagateNoise(w, w.player.pos)).toEqual([]);
    // Fired for real: the guard behind the closed door keeps standing.
    const shot = mk(ROOMS, [guard(10.5, 2.5)]);
    shot.player.angle = Math.PI / 2; // into the south wall
    run(shot, 1, FIRE);
    expect(shot.enemies[0]!.state).toBe('stand');
  });

  it('noise passes open door', () => {
    const w = mk(ROOMS, [guard(10.5, 2.5)]);
    const d = w.doors[0]!;
    d.open = 1;
    d.state = 'open';
    expect(propagateNoise(w, w.player.pos)).toEqual([0]);
  });

  it('noise limited by distance', () => {
    expect(NOISE_MAX_DIST).toBe(20);
    // From (1,1): 20 tiles to x = 21, 21 tiles to x = 22.
    const w = mk(LONG, [guard(21.5, 1.5), guard(22.5, 1.5)], { x: 1, y: 1 });
    expect(propagateNoise(w, w.player.pos)).toEqual([0]);
    expect(propagateNoise(w, w.player.pos, 5)).toEqual([]);
    // Distance is measured along passable tiles, not in a straight line.
    const wind = mk(WINDING, [guard(1.5, 5.5)], { x: 1, y: 1 });
    expect(propagateNoise(wind, wind.player.pos)).toEqual([]);
    expect(propagateNoise(wind, wind.player.pos, 30)).toEqual([0]);
  });

  it('only living enemies are reported', () => {
    const w = mk(HALL, [guard(9.5, 1.5), guard(5.5, 3.5)]);
    w.enemies[0]!.state = 'dead';
    expect(propagateNoise(w, w.player.pos)).toEqual([1]);
  });

  it('knife makes no noise', () => {
    const w = mk(HALL, [guard(9.5, 1.5)], { x: 1, y: 2 }, KNIFE);
    const ev = run(w, 1, FIRE); // a miss
    expect(ev.some((e) => e.t === 'shot')).toBe(false);
    expect(w.enemies[0]!.state).toBe('stand');
    expect(w.playerShots).toEqual([]);
  });

  it('enemy shots make no noise', () => {
    // Guard 0 sees the player and shoots; guard 1, far away with its back turned, must not react.
    const w = mk(LONG, [guard(6.5, 1.5, 'W'), guard(20.5, 1.5, 'E')], { x: 1, y: 1 });
    w.player.god = true;
    const ev = run(w, 120);
    expect(ev.some((e) => e.t === 'shot' && e.by === 0)).toBe(true);
    expect(w.enemies[1]!.state).toBe('stand');
  });
});

describe('hearing a player shot', () => {
  it('a guard in the same room facing away is alerted and faces the shot in the same tick (R13a)', () => {
    const w = mk(HALL, [guard(6.5, 1.5, 'E')]);
    const e = w.enemies[0]!;
    const shotPos = { ...w.player.pos };
    const ev = run(w, 1, FIRE);
    expect(ev).toContainEqual({ t: 'shot', by: 'player', weapon: 'pistol', pos: shotPos });
    expect(e.state).toBe('alerted');
    expect(e.angle).toBeCloseTo(angleTo(e.pos, shotPos), 9);
    expect(e.lastSeen).toEqual(shotPos);
    expect(e.reaction).toBeGreaterThanOrEqual(REACTION[0]);
    expect(e.reaction).toBeLessThan(REACTION[1]);
    expect(ev.filter((x) => x.t === 'alert')).toEqual([{ t: 'alert', enemy: 0 }]);
  });

  it('a heard dog barks', () => {
    const w = mk(HALL, [{ type: 'enemy', kind: 'dog', x: 9.5, y: 1.5, facing: 'E' }]);
    w.player.angle = Math.PI / 2;
    const ev = run(w, 1, FIRE);
    expect(w.enemies[0]!.state).toBe('alerted');
    expect(ev).toContainEqual({ t: 'bark', enemy: 0 });
  });

  it('a heard enemy alarms its partner, even one the noise does not reach', () => {
    // Guard 0 is in the player's room, guard 1 is behind the closed door, 2 tiles away: they are partners.
    const w = mk(ROOMS, [guard(5.5, 2.5, 'E'), guard(7.5, 2.5, 'E')]);
    const [a, b] = w.enemies;
    expect(a!.partner).toBe(1);
    w.player.angle = Math.PI / 2; // into the south wall, so nobody is hit
    const shotPos = { ...w.player.pos };
    const ev = run(w, 1, FIRE);
    expect(a!.state).toBe('alerted');
    expect(b!.state).toBe('alerted');
    expect(b!.lastSeen).toEqual(shotPos);
    expect(ev.filter((x) => x.t === 'alert')).toEqual([
      { t: 'alert', enemy: 0 },
      { t: 'alert', enemy: 1 },
    ]);
  });

  it('a chasing enemy keeps its state and only learns where the shot came from when it cannot see the player', () => {
    const w = mk(HALL, [guard(9.5, 1.5, 'E')]);
    const e = w.enemies[0]!;
    e.state = 'chase';
    e.lastSeen = { x: 10.5, y: 3.5 };
    w.player.angle = Math.PI / 2;
    const shotPos = { ...w.player.pos };
    const ev = run(w, 1, FIRE);
    expect(e.state).toBe('chase');
    expect(e.lastSeen).toEqual(shotPos);
    expect(ev.some((x) => x.t === 'alert')).toBe(false);
  });

  it('records every player firearm shot and whether an enemy heard it', () => {
    const w = mk(ROOMS, [guard(10.5, 2.5)]);
    w.player.angle = Math.PI / 2;
    run(w, 1, FIRE);
    expect(w.playerShots).toEqual([{ tick: 0, heard: false }]);
    const d = w.doors[0]!;
    d.open = 1;
    d.state = 'open';
    d.timer = 10;
    run(w, 29);
    run(w, 1, FIRE);
    expect(w.playerShots).toEqual([
      { tick: 0, heard: false },
      { tick: 30, heard: true },
    ]);
  });
});

describe('noise and pushwalls', () => {
  it('a moving pushwall blocks noise', () => {
    // The player pushes the secret wall at (2,1) east along the corridor; the guard is behind it.
    const grid = ['##########', '#.P......#', '##########'];
    const w = mk(grid, [guard(7.5, 1.5)], { x: 1, y: 1 });
    run(w, 1, { ...IDLE, use: true });
    run(w, 30); // offset about 0.5: the block covers (2,1) and (3,1)
    const pw = w.pushwalls[0]!;
    expect(pw.active).toBe(true);
    expect(w.grid.tile(2, 1)).toBe('empty');
    expect(propagateNoise(w, w.player.pos)).toEqual([]);
    // The same corridor without the moving block carries the sound.
    pw.active = false;
    expect(propagateNoise(w, w.player.pos)).toEqual([0]);
  });
});
