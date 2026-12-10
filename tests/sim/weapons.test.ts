import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { hashWorld } from '../../src/sim/hash';
import type { Command, Loadout, SimEvent, World } from '../../src/sim/types';
import { WEAPONS, hitscan } from '../../src/sim/weapons';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const FIRE: Command = { ...IDLE, fire: true };
const CORRIDOR = ['##########################', '#........................#', '##########################'];

function mk(objects: LevelObject[] = [], loadout: Loadout = DEFAULT_LOADOUT, grid: string[] = CORRIDOR, seed = 7): World {
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { x: 1, y: 1, facing: 'E' } }),
    seed,
    loadout,
  );
}

const guardAt = (x: number, facing: 'E' | 'W' = 'W'): LevelObject => ({ type: 'enemy', kind: 'guard', x, y: 1.5, facing });
const lampAt = (x: number, y = 1.5): LevelObject => ({ type: 'light', x, y, color: 'warm', mode: 'steady' });

/** Runs `n` ticks with the same command and returns all events emitted. */
function run(w: World, cmd: Command, n = 1): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

const shots = (ev: SimEvent[]) => ev.filter((e) => e.t === 'shot');
const hits = (ev: SimEvent[]) => ev.filter((e): e is Extract<SimEvent, { t: 'hit' }> => e.t === 'hit');

const KNIFE: Loadout = { health: 100, ammo: 16, weapons: ['knife', 'pistol'], current: 'knife' };

describe('player weapons', () => {
  it('pistol consumes one ammo and respects cooldown', () => {
    const n = Math.round(WEAPONS.pistol.cooldown * 60); // cooldown in ticks
    const w = mk();
    const ev = run(w, FIRE); // tick 0
    expect(w.player.ammo).toBe(15);
    expect(shots(ev)).toEqual([{ t: 'shot', by: 'player', weapon: 'pistol', pos: { x: 1.5, y: 1.5 } }]);
    run(w, IDLE); // tick 1
    expect(shots(run(w, FIRE))).toEqual([]); // tick 2: a press during cooldown does not fire yet (it is buffered)
    expect(w.player.ammo).toBe(15);
    run(w, IDLE, n - 4); // ticks 3..n-2
    expect(shots(run(w, IDLE))).toEqual([]); // tick n-1: (n-1)/60 s < cooldown
    expect(shots(run(w, IDLE))).toHaveLength(1); // tick n: the buffered press fires
    expect(w.player.ammo).toBe(14);
  });

  it('pistol fires again exactly one cooldown (WEAPONS.pistol.cooldown) after the previous shot', () => {
    const n = Math.round(WEAPONS.pistol.cooldown * 60);
    const w = mk();
    run(w, FIRE); // tick 0
    run(w, IDLE, n - 1); // ticks 1..n-1
    expect(shots(run(w, FIRE))).toHaveLength(1); // tick n
  });

  it('pistol does not auto-fire while held', () => {
    const w = mk();
    expect(shots(run(w, FIRE, 60))).toHaveLength(1);
    expect(w.player.ammo).toBe(15);
  });

  it('auto weapon fires while held', () => {
    const w = mk([], { health: 100, ammo: 50, weapons: ['knife', 'pistol', 'lmg'], current: 'lmg' });
    const ev = run(w, FIRE, 60);
    expect(shots(ev)).toHaveLength(8); // 1/8 s cooldown over one second
    expect(shots(ev).every((e) => e.t === 'shot' && e.weapon === 'lmg')).toBe(true);
    expect(w.player.ammo).toBe(42);
    expect(shots(run(w, IDLE, 10))).toEqual([]);
  });

  it('hmg keeps its nominal rate of 14 shots per second', () => {
    const w = mk([], { health: 100, ammo: 99, weapons: ['knife', 'hmg'], current: 'hmg' });
    expect(shots(run(w, FIRE, 60))).toHaveLength(14);
    expect(w.player.cooldown).toBeGreaterThanOrEqual(0);
  });

  it('no ammo falls back to knife', () => {
    const w = mk([], { health: 100, ammo: 1, weapons: ['knife', 'pistol'], current: 'pistol' });
    expect(shots(run(w, FIRE))).toHaveLength(1);
    expect(w.player.ammo).toBe(0);
    expect(w.player.current).toBe('knife');

    const lmg = mk([], { health: 100, ammo: 3, weapons: ['knife', 'lmg'], current: 'lmg' });
    expect(shots(run(lmg, FIRE, 60))).toHaveLength(3);
    expect(lmg.player.ammo).toBe(0);
    expect(lmg.player.current).toBe('knife');
  });

  it('selecting a firearm with no ammo is ignored', () => {
    const w = mk([], { health: 100, ammo: 0, weapons: ['knife', 'pistol'], current: 'knife' });
    run(w, { ...IDLE, select: 'pistol' });
    expect(w.player.current).toBe('knife');
  });

  it('backstab kills unalerted enemy from behind', () => {
    const w = mk([guardAt(3.5, 'E')], KNIFE);
    w.player.pos = { x: 2.6, y: 1.5 };
    const ev = run(w, FIRE);
    const e = w.enemies[0]!;
    expect(e.state).toBe('dead');
    expect(e.health).toBe(0);
    expect(hits(ev)).toEqual([{ t: 'hit', target: 0, dmg: 25 }]);
    expect(ev).toContainEqual({ t: 'death', enemy: 0 });
    expect(w.stats.kills).toBe(1);
  });

  it('backstab also works on a patrolling enemy', () => {
    const w = mk([guardAt(3.5, 'E')], KNIFE);
    w.enemies[0]!.state = 'patrol';
    w.player.pos = { x: 2.6, y: 1.5 };
    run(w, FIRE);
    expect(w.enemies[0]!.state).toBe('dead');
  });

  it('knife from front does normal damage', () => {
    const w = mk([guardAt(3.5, 'W')], KNIFE);
    w.player.pos = { x: 2.6, y: 1.5 };
    const ev = run(w, FIRE);
    const e = w.enemies[0]!;
    const [hit] = hits(ev);
    expect(hit).toBeDefined();
    expect(hit!.dmg).toBeGreaterThanOrEqual(10);
    expect(hit!.dmg).toBeLessThanOrEqual(18);
    expect(e.health).toBe(25 - hit!.dmg);
    expect(e.state).not.toBe('dead');
    expect(ev.some((x) => x.t === 'death')).toBe(false);
  });

  it('knife from front kills a guard in two or three stabs', () => {
    const cooldownTicks = Math.ceil(WEAPONS.knife.cooldown * 60);
    const seen = new Set<number>();
    // Damage rolls come from the world rng; over seeds 1..40 both outcomes occur.
    for (let seed = 1; seed <= 40; seed++) {
      const w = mk([guardAt(3.5, 'W')], KNIFE, CORRIDOR, seed);
      w.player.pos = { x: 2.6, y: 1.5 };
      const e = w.enemies[0]!;
      const ev: SimEvent[] = [];
      let stabs = 0;
      while (e.state !== 'dead' && stabs < 5) {
        const before = e.health;
        ev.push(...run(w, FIRE)); // press
        stabs++;
        expect(e.health).toBeLessThan(before); // every stab connects
        if (stabs === 1) expect(e.state).not.toBe('dead');
        ev.push(...run(w, IDLE, cooldownTicks)); // release and wait out the cooldown
        // Alerted and then chasing, the guard holds its ground within CHASE_HOLD_DIST: still in knife reach.
        expect(e.pos).toEqual({ x: 3.5, y: 1.5 });
      }
      expect(e.state).toBe('dead');
      expect(stabs).toBeGreaterThanOrEqual(2);
      expect(stabs).toBeLessThanOrEqual(3);
      expect(ev.filter((x) => x.t === 'death')).toEqual([{ t: 'death', enemy: 0 }]);
      expect(w.stats.kills).toBe(1);
      seen.add(stabs);
    }
    expect([...seen].sort()).toEqual([2, 3]);
  });

  it('alerted enemy not backstabbable', () => {
    const w = mk([guardAt(3.5, 'E')], KNIFE);
    w.enemies[0]!.state = 'alerted';
    w.player.pos = { x: 2.6, y: 1.5 };
    const ev = run(w, FIRE);
    const e = w.enemies[0]!;
    expect(e.state).not.toBe('dead');
    expect(e.health).toBe(25 - hits(ev)[0]!.dmg);
    expect(e.health).toBeGreaterThan(0);
    expect(hits(ev)[0]!.dmg).toBeLessThanOrEqual(18);
  });

  it('knife is silent (no shot event)', () => {
    const w = mk([guardAt(3.5, 'W')], KNIFE);
    w.player.pos = { x: 2.6, y: 1.5 };
    const ev = run(w, FIRE);
    expect(hits(ev)).toHaveLength(1);
    expect(shots(ev)).toEqual([]);
    expect(w.player.ammo).toBe(16);
    // A miss is silent too.
    const miss = mk([], KNIFE);
    expect(shots(run(miss, FIRE))).toEqual([]);
  });

  it('knife reaches only 1.0 tile', () => {
    const w = mk([guardAt(3.5, 'W')], KNIFE);
    w.player.pos = { x: 2.1, y: 1.5 }; // surface at 1.1
    expect(hits(run(w, FIRE))).toEqual([]);
  });

  it('knife never hits lamps', () => {
    const w = mk([lampAt(2.2)], KNIFE);
    const ev = run(w, FIRE);
    expect(w.lights[0]!.broken).toBe(false);
    expect(ev.some((e) => e.t === 'lampBroken')).toBe(false);
  });

  it('shot breaks lamp only when no enemy hit', () => {
    const w = mk([guardAt(4.5), lampAt(7.5)]);
    const first = run(w, FIRE);
    expect(hits(first)).toHaveLength(1);
    expect(w.lights[0]!.broken).toBe(false);
    expect(first.some((e) => e.t === 'lampBroken')).toBe(false);

    w.enemies[0]!.state = 'dead'; // bodies do not stop bullets
    run(w, IDLE, 25);
    const second = run(w, FIRE);
    expect(hits(second)).toEqual([]);
    expect(second).toContainEqual({ t: 'lampBroken', light: 0 });
    expect(w.lights[0]!.broken).toBe(true);

    run(w, IDLE, 25);
    expect(run(w, FIRE).some((e) => e.t === 'lampBroken')).toBe(false); // already broken
  });

  it('select weapon not owned is ignored', () => {
    const w = mk();
    run(w, { ...IDLE, select: 'lmg' });
    expect(w.player.current).toBe('pistol');
    run(w, { ...IDLE, select: 'knife' });
    expect(w.player.current).toBe('knife');
    run(w, { ...IDLE, select: 'pistol' });
    expect(w.player.current).toBe('pistol');
  });

  it('damage falls off with distance', () => {
    const seed = 11;
    const dmgAt = (x: number): { dmg: number; dist: number } => {
      const w = mk([guardAt(x)], DEFAULT_LOADOUT, CORRIDOR, seed);
      const ev = run(w, FIRE);
      // Re-trace the same ray to learn the hit distance.
      const r = createRng(seed);
      const s = WEAPONS.pistol.spread;
      const angle = r.range(-s / 2, s / 2);
      const h = hitscan(mk([guardAt(x)], DEFAULT_LOADOUT, CORRIDOR, seed), { x: 1.5, y: 1.5 }, angle, 40);
      expect(h.kind).toBe('enemy');
      return { dmg: hits(ev)[0]!.dmg, dist: h.kind === 'enemy' ? h.dist : NaN };
    };
    const r = createRng(seed);
    r.next(); // spread
    const base = Math.floor(r.range(12, 21));
    const near = dmgAt(3.5);
    const mid = dmgAt(10.5);
    const far = dmgAt(22.5);
    expect(near.dmg).toBe(Math.max(1, Math.round(base * (1 - near.dist / 20))));
    expect(mid.dmg).toBe(Math.max(1, Math.round(base * (1 - mid.dist / 20))));
    expect(far.dmg).toBe(Math.max(1, Math.round(base * 0.5))); // capped at half
    expect(near.dmg).toBeGreaterThan(far.dmg);
    expect(near.dmg).toBeGreaterThanOrEqual(mid.dmg);
  });

  it('lethal hit kills, emits death and counts the kill', () => {
    const w = mk([guardAt(4.5)]);
    w.enemies[0]!.health = 3;
    const ev = run(w, FIRE);
    expect(w.enemies[0]!.state).toBe('dead');
    expect(w.enemies[0]!.health).toBe(0);
    expect(ev).toContainEqual({ t: 'death', enemy: 0 });
    expect(w.stats.kills).toBe(1);
  });

  it('lastShotTick records every attack including the knife', () => {
    const w = mk([], KNIFE);
    expect(w.player.lastShotTick).toBeLessThan(-1000);
    run(w, IDLE, 3);
    run(w, FIRE); // tick 3
    expect(w.player.lastShotTick).toBe(3);
  });

  it('lastShotWeapon keeps the firearm that fired the last bullet', () => {
    const w = mk([], { health: 100, ammo: 1, weapons: ['knife', 'pistol'], current: 'pistol' });
    run(w, FIRE);
    expect(w.player.current).toBe('knife');
    expect(w.player.lastShotWeapon).toBe('pistol');
  });

  it('spread comes from the world rng and is deterministic', () => {
    const a = mk([], { health: 100, ammo: 99, weapons: ['knife', 'hmg'], current: 'hmg' });
    const b = mk([], { health: 100, ammo: 99, weapons: ['knife', 'hmg'], current: 'hmg' });
    const before = a.rng.getState();
    run(a, FIRE, 30);
    run(b, FIRE, 30);
    expect(a.rng.getState()).not.toBe(before);
    expect(hashWorld(a)).toBe(hashWorld(b));
  });
});

describe('hitscan', () => {
  const DOOR = ['#########', '#...D...#', '#########'];

  it('returns the range when nothing blocks within it', () => {
    expect(hitscan(mk(), { x: 1.5, y: 1.5 }, 0, 2)).toEqual({ kind: 'wall', dist: 2 });
  });

  it('stops at a wall', () => {
    const h = hitscan(mk(), { x: 1.5, y: 1.5 }, Math.PI, 40);
    expect(h.kind).toBe('wall');
    expect(h.kind === 'wall' && h.dist).toBeCloseTo(0.5);
  });

  it('stops at a closed door plane and passes a fully open door', () => {
    const w = mk([guardAt(6.5)], DEFAULT_LOADOUT, DOOR);
    const closed = hitscan(w, { x: 1.5, y: 1.5 }, 0, 40);
    expect(closed.kind).toBe('wall');
    expect(closed.kind === 'wall' && closed.dist).toBeCloseTo(3);
    w.doors[0]!.open = 0.95;
    expect(hitscan(w, { x: 1.5, y: 1.5 }, 0, 40).kind).toBe('wall');
    w.doors[0]!.open = 1;
    const open = hitscan(w, { x: 1.5, y: 1.5 }, 0, 40);
    expect(open.kind).toBe('enemy');
    expect(open.kind === 'enemy' && open.dist).toBeCloseTo(4.7);
  });

  it('nearest living enemy wins; dead enemies are ignored', () => {
    const w = mk([guardAt(6.5), guardAt(4.5)]);
    const h = hitscan(w, { x: 1.5, y: 1.5 }, 0, 40);
    expect(h).toMatchObject({ kind: 'enemy', id: 1 });
    w.enemies[1]!.state = 'dead';
    expect(hitscan(w, { x: 1.5, y: 1.5 }, 0, 40)).toMatchObject({ kind: 'enemy', id: 0 });
  });

  it('a lamp is hit within 0.08 tiles of the ray, not farther', () => {
    expect(hitscan(mk([lampAt(6.5, 1.57)]), { x: 1.5, y: 1.5 }, 0, 40)).toEqual({ kind: 'lamp', id: 0 });
    expect(hitscan(mk([lampAt(6.5, 1.59)]), { x: 1.5, y: 1.5 }, 0, 40).kind).toBe('wall');
  });

  it('a lamp behind a wall, behind the shooter or a broken lamp is not hit', () => {
    const grid = ['#########', '#...#...#', '#########'];
    expect(hitscan(mk([lampAt(6.5)], DEFAULT_LOADOUT, grid), { x: 1.5, y: 1.5 }, 0, 40).kind).toBe('wall');
    expect(hitscan(mk([lampAt(1.2)]), { x: 1.5, y: 1.5 }, 0, 40).kind).toBe('wall');
    const w = mk([lampAt(6.5)]);
    w.lights[0]!.broken = true;
    expect(hitscan(w, { x: 1.5, y: 1.5 }, 0, 40).kind).toBe('wall');
  });
});

describe('fire click buffering (fix 1a)', () => {
  const PRESS: Command = { ...IDLE, firePressed: true };
  const ticksOf = (cd: number): number => Math.round(cd * 60);

  it('click during cooldown is buffered and fires when ready', () => {
    const n = ticksOf(WEAPONS.pistol.cooldown);
    const w = mk();
    expect(shots(run(w, FIRE))).toHaveLength(1); // tick 0
    run(w, IDLE); // tick 1
    expect(shots(run(w, PRESS))).toEqual([]); // tick 2: still cooling down
    expect(shots(run(w, IDLE, n - 3))).toEqual([]); // ticks 3..n-1
    const ev = run(w, IDLE); // tick n: the buffered click fires
    expect(shots(ev)).toHaveLength(1);
    expect(w.player.lastShotTick).toBe(n);
    expect(w.player.ammo).toBe(14);
  });

  it('only one click is buffered per cooldown', () => {
    const n = ticksOf(WEAPONS.pistol.cooldown);
    const w = mk();
    const ev = run(w, FIRE); // tick 0
    ev.push(...run(w, PRESS, n - 1)); // ticks 1..n-1: many clicks, one buffered
    ev.push(...run(w, IDLE, 3 * n));
    expect(shots(ev)).toHaveLength(2);
    expect(w.player.ammo).toBe(14);
  });

  it('firePressed fires a single-shot weapon even if fire is not held', () => {
    const w = mk();
    expect(shots(run(w, PRESS))).toHaveLength(1);
    expect(w.player.ammo).toBe(15);

    const k = mk([guardAt(3.5, 'W')], KNIFE);
    k.player.pos = { x: 2.6, y: 1.5 };
    expect(hits(run(k, PRESS))).toHaveLength(1);
    expect(k.player.lastShotTick).toBe(0);
  });

  it('pistol fires at 4 shots per second when clicked fast', () => {
    const shotTicks = (cmdAt: (i: number) => Command): number[] => {
      const w = mk();
      const out: number[] = [];
      for (let i = 0; i < 60; i++) {
        if (shots(run(w, cmdAt(i))).length > 0) out.push(i);
      }
      return out;
    };
    // A click every tick (fire stays held, the press edge comes from firePressed).
    expect(shotTicks(() => ({ ...IDLE, fire: true, firePressed: true }))).toEqual([0, 15, 30, 45]);
    // Scripted commands that only toggle `fire` get the same buffering from the held-state edge.
    expect(shotTicks((i) => ({ ...IDLE, fire: i % 2 === 0 }))).toEqual([0, 15, 30, 45]);
  });

  it('knife swings every 0.3 s when clicked fast', () => {
    const w = mk([], KNIFE);
    const swings: number[] = [];
    for (let i = 0; i < 60; i++) {
      run(w, PRESS);
      if (w.player.lastShotTick === i) swings.push(i);
    }
    expect(swings).toEqual([0, 18, 36, 54]);
  });

  it('weapon switch clears the buffered shot', () => {
    const w = mk();
    run(w, FIRE); // tick 0
    run(w, PRESS); // tick 1: buffered
    run(w, { ...IDLE, select: 'knife' }); // tick 2
    run(w, IDLE, 40);
    expect(w.player.current).toBe('knife');
    expect(w.player.lastShotTick).toBe(0);
  });
});
