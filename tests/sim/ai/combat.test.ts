import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { BOSS_ARENA_LEVEL } from '../../../src/level/levels';
import { damageEnemy, damagePlayer, enemyAttack, hitChance } from '../../../src/sim/ai/combat';
import { hashWorld } from '../../../src/sim/hash';
import {
  AIM_TIME,
  DOG_BITE_COOLDOWN,
  DOG_MELEE_RANGE,
  ENEMY_AMMO_DROP,
  ENEMY_ATTACK_RANGE,
  ENEMY_DAMAGE,
  ENEMY_SPEED,
  GUARD_COOLDOWN,
  HIT_CHANCE,
  PAIN_CHANCE,
  PAIN_TIME,
  SOLDIER_BURST,
} from '../../../src/sim/tuning';
import type { AiState, Command, Enemy, SimEvent, World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../../src/sim/world';

// A 22x3 hall, plus a sealed pocket at (1,5) to hide the player in.
const HALL = [
  '########################',
  '#......................#',
  '#......................#',
  '#......................#',
  '########################',
  '#.######################',
  '########################',
];
const POCKET = { x: 1.5, y: 5.5 };

function mk(objects: LevelObject[], seed = 3, player = { x: 1, y: 2 }): World {
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid: HALL, objects, player: { ...player, facing: 'E' } }),
    seed,
    DEFAULT_LOADOUT,
  );
}

const at = (kind: 'guard' | 'soldier' | 'dog', x: number, y = 2.5, facing: 'E' | 'W' = 'W'): LevelObject => ({
  type: 'enemy',
  kind,
  x,
  y,
  facing,
});

function run(w: World, n: number, cmd: Command = IDLE): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

const dist = (e: Enemy, w: World) => Math.hypot(e.pos.x - w.player.pos.x, e.pos.y - w.player.pos.y);
const shotsBy = (ev: SimEvent[], id: number) => ev.filter((x) => x.t === 'shot' && x.by === id);
const playerHits = (ev: SimEvent[]) =>
  ev.filter((x): x is Extract<SimEvent, { t: 'hit' }> => x.t === 'hit' && x.target === 'player');

/** Puts `e` straight into chase after a player it has seen, facing it. */
function chasing(w: World, e: Enemy): void {
  e.state = 'chase';
  e.stateTime = 0;
  e.lastSeen = { ...w.player.pos };
  e.angle = Math.atan2(w.player.pos.y - e.pos.y, w.player.pos.x - e.pos.x);
}

const AIM_TICKS = Math.round(AIM_TIME * 60);

describe('enemy combat (brief Task 12)', () => {
  it('guard shoots when in LOS and cooldown elapsed', () => {
    const w = mk([at('guard', 6.5)]);
    const e = w.enemies[0]!;
    chasing(w, e);
    e.cooldown = 0.5;
    // Cooldown not elapsed: it keeps chasing and does not shoot.
    const before = run(w, 29);
    expect(shotsBy(before, 0)).toEqual([]);
    expect(e.state).toBe('chase');
    // The cooldown runs out on the 30th tick: it stops to aim.
    run(w, 1);
    expect(e.state).toBe('attack');
    const aimAt = { ...e.pos };
    const aim = run(w, AIM_TICKS - 1);
    expect(shotsBy(aim, 0)).toEqual([]);
    expect(e.state).toBe('attack');
    expect(e.pos).toEqual(aimAt);
    expect(e.angle).toBeCloseTo(Math.PI, 12); // faces the player to the west
    // AIM_TIME after it stopped: one pistol shot from where it stands, then back to chase.
    const ev = run(w, 1);
    expect(shotsBy(ev, 0)).toEqual([{ t: 'shot', by: 0, weapon: 'pistol', pos: aimAt }]);
    expect(e.state).toBe('chase');
    const hits = playerHits(ev);
    expect(hits.length).toBeLessThanOrEqual(1);
    if (hits[0]) {
      expect(hits[0].dmg).toBeGreaterThanOrEqual(ENEMY_DAMAGE.guard[0]);
      expect(hits[0].dmg).toBeLessThanOrEqual(ENEMY_DAMAGE.guard[1]);
    }
    expect(w.player.health).toBe(100 - (hits[0]?.dmg ?? 0));
  });

  it('hit chance decreases with distance', () => {
    expect(HIT_CHANCE).toEqual({ base: 0.85, perTile: 0.04, moving: 0.15, min: 0.15, max: 0.85 });
    expect(hitChance(0, false)).toBeCloseTo(0.85, 12);
    expect(hitChance(5, false)).toBeCloseTo(0.65, 12);
    expect(hitChance(5, true)).toBeCloseTo(0.5, 12);
    expect(hitChance(20, false)).toBeCloseTo(0.15, 12);
    expect(hitChance(15, true)).toBeCloseTo(0.15, 12);

    // Statistically, 2000 shots per case with a fixed seed.
    const rate = (d: number, moving: boolean): number => {
      const w = mk([at('guard', 1.5 + d)], 12345);
      const e = w.enemies[0]!;
      w.player.health = 1e9;
      w.player.moved = moving;
      let hits = 0;
      for (let i = 0; i < 2000; i++) {
        enemyAttack(w, e);
        hits += playerHits(takeEvents(w)).length;
      }
      return hits / 2000;
    };
    const near = rate(2, false);
    const mid = rate(6, false);
    const far = rate(10, false);
    const nearMoving = rate(2, true);
    expect(Math.abs(near - 0.77)).toBeLessThan(0.035);
    expect(Math.abs(mid - 0.61)).toBeLessThan(0.035);
    expect(Math.abs(far - 0.45)).toBeLessThan(0.035);
    expect(Math.abs(nearMoving - 0.62)).toBeLessThan(0.035);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(near).toBeGreaterThan(nearMoving);
  });

  it('dog bites only in melee range', () => {
    const w = mk([at('dog', 8.5)]);
    const e = w.enemies[0]!;
    chasing(w, e);
    w.player.health = 1000;
    const biteTicks: number[] = [];
    const ev: SimEvent[] = [];
    for (let i = 0; i < 60 * 6; i++) {
      const tickEv = run(w, 1);
      ev.push(...tickEv);
      const hits = playerHits(tickEv);
      if (hits.length > 0) {
        expect(dist(e, w)).toBeLessThanOrEqual(DOG_MELEE_RANGE + 1e-9);
        for (const h of hits) {
          expect(h.dmg).toBeGreaterThanOrEqual(ENEMY_DAMAGE.dog[0]);
          expect(h.dmg).toBeLessThanOrEqual(ENEMY_DAMAGE.dog[1]);
        }
        biteTicks.push(i);
      }
    }
    expect(biteTicks.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < biteTicks.length; i++) {
      expect(biteTicks[i]! - biteTicks[i - 1]!).toBe(Math.round(DOG_BITE_COOLDOWN * 60));
    }
    // It stops at melee range (not CHASE_HOLD_DIST) and never shoots.
    expect(dist(e, w)).toBeLessThanOrEqual(DOG_MELEE_RANGE);
    expect(dist(e, w)).toBeGreaterThan(DOG_MELEE_RANGE - ENEMY_SPEED.dog / 60 - 1e-9);
    expect(ev.some((x) => x.t === 'shot')).toBe(false);
    expect(e.state).toBe('chase');
  });

  it('enemy death drops ammo and counts kill', () => {
    const w = mk([at('guard', 6.5), at('soldier', 8.5), at('dog', 10.5)]);
    expect(ENEMY_AMMO_DROP).toBe(4);
    const [guard, soldier, dog] = w.enemies;
    guard!.health = 5;
    damageEnemy(w, 0, 10);
    expect(guard!.state).toBe('dead');
    expect(guard!.health).toBe(0);
    expect(takeEvents(w)).toEqual([
      { t: 'hit', target: 0, dmg: 10 },
      { t: 'death', enemy: 0 },
    ]);
    expect(w.stats.kills).toBe(1);
    expect(w.pickups).toEqual([{ kind: 'ammo', pos: { x: 6.5, y: 2.5 }, taken: false, amount: 4 }]);
    expect(w.pickups[0]!.pos).not.toBe(guard!.pos);

    // A dead enemy takes no more damage: the kill and the drop count once.
    damageEnemy(w, 0, 10);
    expect(takeEvents(w)).toEqual([]);
    expect(w.stats.kills).toBe(1);
    expect(w.pickups).toHaveLength(1);

    damageEnemy(w, 1, 100);
    expect(soldier!.state).toBe('dead');
    expect(w.pickups[1]).toEqual({ kind: 'ammo', pos: { x: 8.5, y: 2.5 }, taken: false, amount: 4 });
    damageEnemy(w, 2, 100);
    expect(dog!.state).toBe('dead');
    expect(w.pickups).toHaveLength(2); // dogs drop nothing
    expect(w.stats.kills).toBe(3);
  });

  it('player dies at zero health', () => {
    // Two dogs in bite range of the player, both ready to bite on the same tick.
    const w = mk([at('dog', 2.3), at('dog', 1.5, 1.7)]);
    for (const e of w.enemies) chasing(w, e);
    w.player.health = 3;
    const ev = run(w, 1);
    expect(w.player.health).toBe(0);
    expect(w.status).toBe('dead');
    expect(playerHits(ev)).toHaveLength(1); // the second bite comes after death and does nothing
    expect(ev.filter((x) => x.t === 'playerDied')).toEqual([{ t: 'playerDied' }]);
    const tick = w.tick;
    expect(run(w, 60)).toEqual([]);
    expect(w.tick).toBe(tick);
  });

  it('god mode prevents damage', () => {
    const w = mk([at('dog', 2.3), at('dog', 1.5, 1.7), at('guard', 5.5), at('soldier', 6.5, 3.5)]);
    for (const e of w.enemies) chasing(w, e);
    w.player.god = true;
    const ev = run(w, 60 * 5);
    expect(w.player.health).toBe(100);
    expect(playerHits(ev)).toEqual([]);
    expect(w.status).toBe('playing');
    // The enemies did attack.
    expect(shotsBy(ev, 2).length).toBeGreaterThan(0);
    expect(shotsBy(ev, 3).length).toBeGreaterThan(0);
  });

  it('pain interrupts attack', () => {
    const outcomes = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const w = mk([at('soldier', 6.5)], seed);
      const e = w.enemies[0]!;
      chasing(w, e);
      w.player.god = true;
      run(w, 1);
      expect(e.state).toBe('attack');
      run(w, 5); // aiming
      const pos = { ...e.pos };
      damageEnemy(w, 0, 1);
      takeEvents(w);
      if (e.state === 'pain') {
        outcomes.add('pain');
        // In pain: no movement and no shot, also not at the tick the aimed shot was due.
        const ev = run(w, Math.round(PAIN_TIME * 60) - 1);
        expect(shotsBy(ev, 0)).toEqual([]);
        expect(e.state).toBe('pain');
        expect(e.pos).toEqual(pos);
        run(w, 1);
        expect(e.state).toBe('chase');
      } else {
        outcomes.add('no pain');
        expect(e.state).toBe('attack');
        const ev = run(w, AIM_TICKS - 5); // the shot is due AIM_TICKS after the tick the attack started
        expect(shotsBy(ev, 0)).toHaveLength(1);
      }
    }
    expect([...outcomes].sort()).toEqual(['no pain', 'pain']);
  });
});

describe('enemy combat rulings (R12)', () => {
  it('a guard never starts an attack beyond ENEMY_ATTACK_RANGE', () => {
    expect(ENEMY_ATTACK_RANGE).toBe(10);
    const w = mk([at('guard', 15.5)]);
    const e = w.enemies[0]!;
    chasing(w, e);
    w.player.god = true;
    let started = -1;
    for (let i = 0; i < 60 * 8 && started < 0; i++) {
      const d = dist(e, w);
      run(w, 1);
      if (e.state === 'attack') {
        started = i;
        expect(d).toBeLessThanOrEqual(ENEMY_ATTACK_RANGE);
        expect(d).toBeGreaterThan(ENEMY_ATTACK_RANGE - 0.1);
      }
    }
    expect(started).toBeGreaterThan(0);
  });

  it('guard attacks start GUARD_COOLDOWN apart, drawn from the rng', () => {
    expect(GUARD_COOLDOWN).toEqual([1.0, 1.6]);
    const w = mk([at('guard', 6.5)]);
    const e = w.enemies[0]!;
    chasing(w, e);
    w.player.god = true;
    const ticks: number[] = [];
    for (let i = 0; i < 60 * 30; i++) {
      if (shotsBy(run(w, 1), 0).length > 0) ticks.push(i);
    }
    const gaps = ticks.slice(1).map((t, i) => t - ticks[i]!);
    expect(gaps.length).toBeGreaterThan(15);
    for (const g of gaps) {
      expect(g).toBeGreaterThanOrEqual(GUARD_COOLDOWN[0] * 60);
      expect(g).toBeLessThanOrEqual(GUARD_COOLDOWN[1] * 60 + 1);
    }
    expect(new Set(gaps).size).toBeGreaterThan(5);
  });

  it('soldier fires bursts of 3 shots 0.12 s apart, a burst every 1.8 s', () => {
    expect(SOLDIER_BURST).toEqual({ shots: 3, gap: 0.12, every: 1.8 });
    const w = mk([at('soldier', 6.5)]);
    const e = w.enemies[0]!;
    chasing(w, e);
    w.player.god = true;
    const ticks: number[] = [];
    for (let i = 0; i < 60 * 6; i++) {
      const s = shotsBy(run(w, 1), 0);
      expect(s.length).toBeLessThanOrEqual(1);
      for (const x of s) {
        expect(x).toMatchObject({ weapon: 'lmg' });
        ticks.push(i);
      }
    }
    expect(ticks.length).toBeGreaterThanOrEqual(9);
    for (let b = 0; b + 2 < ticks.length; b += 3) {
      // 0.3 s aim, then shots at 0.30, 0.42 and 0.54 s after the attack started.
      expect(ticks[b + 1]! - ticks[b]!).toBe(Math.ceil((AIM_TIME + SOLDIER_BURST.gap) * 60 - 1e-9) - AIM_TICKS);
      expect(ticks[b + 2]! - ticks[b]!).toBe(Math.ceil((AIM_TIME + 2 * SOLDIER_BURST.gap) * 60 - 1e-9) - AIM_TICKS);
      if (b + 3 < ticks.length) expect(ticks[b + 3]! - ticks[b]!).toBe(Math.round(SOLDIER_BURST.every * 60));
    }
  });

  it('line of sight lost at fire time: no shot, back to chase', () => {
    const w = mk([at('guard', 6.5)]);
    const e = w.enemies[0]!;
    chasing(w, e);
    run(w, 1);
    expect(e.state).toBe('attack');
    run(w, 5);
    w.player.pos = { ...POCKET };
    const ev = run(w, AIM_TICKS - 5);
    expect(shotsBy(ev, 0)).toEqual([]);
    expect(e.state).toBe('chase');
  });

  it('dogs bark when alerted, guards do not', () => {
    const w = mk([at('dog', 6.5), at('guard', 9.5, 1.5)]);
    const ev = run(w, 1);
    expect(ev.filter((x) => x.t === 'alert' || x.t === 'bark')).toEqual([
      { t: 'alert', enemy: 0 },
      { t: 'bark', enemy: 0 },
      { t: 'alert', enemy: 1 },
    ]);
  });

  it('player.moved is true only on ticks the player actually moved', () => {
    const w = mk([]);
    expect(w.player.moved).toBe(false);
    run(w, 1, { ...IDLE, forward: 1 });
    expect(w.player.moved).toBe(true);
    run(w, 1);
    expect(w.player.moved).toBe(false);
    // Walking into the west wall: moves until it touches it, then no longer counts as moving.
    w.player.angle = Math.PI;
    run(w, 30, { ...IDLE, forward: 1 });
    expect(w.player.moved).toBe(false);
    run(w, 1, { ...IDLE, turn: 0.1 });
    expect(w.player.moved).toBe(false);
  });

  it('pain chance is PAIN_CHANCE', () => {
    expect(PAIN_CHANCE).toBe(0.5);
    expect(PAIN_TIME).toBe(0.25);
    const w = mk([at('guard', 6.5)], 777);
    const e = w.enemies[0]!;
    e.health = 1e9;
    let pains = 0;
    for (let i = 0; i < 2000; i++) {
      e.state = 'chase' as AiState;
      damageEnemy(w, 0, 1);
      if (e.state === 'pain') pains++;
    }
    expect(Math.abs(pains / 2000 - PAIN_CHANCE)).toBeLessThan(0.035);
  });

  it('damage makes a stand, patrol, search or alerted enemy chase the player', () => {
    const states: AiState[] = ['stand', 'patrol', 'search', 'alerted'];
    for (const s of states) {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 12; seed++) {
        // Facing away from the player, which stands out of its sight.
        const w = mk([at('guard', 6.5, 2.5, 'E')], seed);
        const e = w.enemies[0]!;
        e.state = s;
        e.patrol = [{ x: 10.5, y: 2.5 }];
        damageEnemy(w, 0, 1);
        seen.add(e.state);
        expect(['chase', 'pain']).toContain(e.state);
        expect(e.lastSeen).toEqual(w.player.pos);
        run(w, Math.round(PAIN_TIME * 60));
        expect(e.state === 'chase' || e.state === 'attack').toBe(true);
      }
      expect([...seen].sort()).toEqual(['chase', 'pain']);
    }
  });
});

describe('enemy combat fix round 1', () => {
  it('a dead guard or soldier drops ENEMY_AMMO_DROP rounds; level-placed pickups keep no amount', () => {
    const w = mk([at('guard', 6.5), at('soldier', 8.5), { type: 'pickup', kind: 'ammo', x: 3.5, y: 1.5 }]);
    expect(w.pickups[0]!.amount).toBeUndefined();
    damageEnemy(w, 0, 100);
    damageEnemy(w, 1, 100);
    expect(w.pickups.slice(1).map((p) => p.amount)).toEqual([ENEMY_AMMO_DROP, ENEMY_AMMO_DROP]);
    expect(ENEMY_AMMO_DROP).toBe(4);
  });

  it('a player killed this tick cannot use the elevator in the same tick', () => {
    // The player faces the elevator; a dog behind it bites the last health away before the use step runs.
    const w = createWorld(
      parseLevel({
        id: 't',
        name: 'T',
        grid: ['######', '#...E#', '######'],
        objects: [at('dog', 2.7, 1.5)],
        player: { x: 3, y: 1, facing: 'E' },
      }),
      3,
      DEFAULT_LOADOUT,
    );
    chasing(w, w.enemies[0]!);
    w.player.health = 3;
    step(w, { ...IDLE, use: true });
    const ev = takeEvents(w);
    expect(w.status).toBe('dead');
    expect(ev.filter((x) => x.t === 'playerDied')).toHaveLength(1);
    expect(ev.some((x) => x.t === 'levelComplete')).toBe(false);
  });

  it('no enemy shoots after the player died earlier in the same tick', () => {
    // Dog 0 bites first and kills; guard 1 has a shot due on the same tick.
    const w = mk([at('dog', 2.3), at('guard', 6.5)]);
    const [dog, guard] = w.enemies;
    chasing(w, dog!);
    chasing(w, guard!);
    guard!.state = 'attack';
    guard!.stateTime = AIM_TIME;
    guard!.shots = 0;
    w.player.health = 3;
    const ev = run(w, 1);
    const died = ev.findIndex((x) => x.t === 'playerDied');
    expect(died).toBeGreaterThanOrEqual(0);
    expect(ev.slice(died).some((x) => x.t === 'shot')).toBe(false);
  });
});

describe('enemy animation ticks (R12j)', () => {
  it('lastShotTick and deathTick start far in the past', () => {
    const w = mk([at('guard', 6.5)]);
    expect(w.enemies[0]!.lastShotTick).toBeLessThan(-1000);
    expect(w.enemies[0]!.deathTick).toBeLessThan(-1000);
  });

  it('an enemy shot sets lastShotTick to the tick of the shot', () => {
    const w = mk([at('guard', 6.5)]);
    const e = w.enemies[0]!;
    chasing(w, e);
    w.player.health = 1000;
    run(w, 5);
    e.state = 'attack';
    e.stateTime = AIM_TIME;
    e.shots = 0;
    const tick = w.tick;
    const ev = run(w, 1);
    expect(shotsBy(ev, e.id)).toHaveLength(1);
    expect(e.lastShotTick).toBe(tick);
    run(w, 3);
    expect(e.lastShotTick).toBe(tick);
  });

  it('a dog bite sets lastShotTick to the tick of the bite', () => {
    const w = mk([at('dog', 2.3)]);
    const e = w.enemies[0]!;
    chasing(w, e);
    w.player.health = 1000;
    let biteTick = -1;
    for (let i = 0; i < 120 && biteTick < 0; i++) {
      const tick = w.tick;
      if (playerHits(run(w, 1)).length > 0) biteTick = tick;
    }
    expect(biteTick).toBeGreaterThanOrEqual(0);
    expect(e.lastShotTick).toBe(biteTick);
  });

  it('the killing hit sets deathTick once; damage to the corpse does not move it', () => {
    const w = mk([at('guard', 6.5)]);
    const e = w.enemies[0]!;
    run(w, 7);
    damageEnemy(w, e.id, 5);
    expect(e.state).not.toBe('dead');
    expect(e.deathTick).toBeLessThan(-1000);
    damageEnemy(w, e.id, 1000);
    expect(e.state).toBe('dead');
    expect(e.deathTick).toBe(7);
    w.tick += 20;
    damageEnemy(w, e.id, 1000);
    expect(e.deathTick).toBe(7);
  });

  it('determinism: same seed and fight give the same hash, and the new fields are hashed', () => {
    const fight = () => {
      const w = mk([at('guard', 6.5), at('soldier', 8.5), at('dog', 10.5)], 11);
      for (const e of w.enemies) chasing(w, e);
      w.player.health = 100000;
      run(w, 600);
      damageEnemy(w, 0, 1000);
      run(w, 30);
      return w;
    };
    const a = fight();
    const b = fight();
    expect(a.enemies.some((e) => e.lastShotTick >= 0)).toBe(true);
    expect(a.enemies[0]!.deathTick).toBeGreaterThan(0);
    expect(hashWorld(a)).toBe(hashWorld(b));
    b.enemies[1]!.lastShotTick++;
    expect(hashWorld(a)).not.toBe(hashWorld(b));
    b.enemies[1]!.lastShotTick--;
    b.enemies[0]!.deathTick++;
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });
});

describe('who hit the player (AI-PROMPT Task 2)', () => {
  /** Lets `e` attack until one of its attacks hits the player; returns that tick's player hits. */
  function firstHit(w: World, e: Enemy): Extract<SimEvent, { t: 'hit' }>[] {
    w.player.health = 1e9;
    for (let i = 0; i < 200; i++) {
      enemyAttack(w, e);
      const hits = playerHits(takeEvents(w));
      if (hits.length > 0) return hits;
    }
    throw new Error('no hit in 200 attacks');
  }

  it("a guard's shot that hits the player names the guard as `by`", () => {
    const w = mk([at('dog', 10.5), at('guard', 3.5)]);
    const guard = w.enemies.find((e) => e.kind === 'guard')!;
    expect(guard.id).not.toBe(0);
    const hits = firstHit(w, guard);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.by).toBe(guard.id);
  });

  it("a soldier's shot names the soldier", () => {
    const w = mk([at('guard', 10.5), at('soldier', 3.5)]);
    const soldier = w.enemies.find((e) => e.kind === 'soldier')!;
    expect(firstHit(w, soldier)[0]!.by).toBe(soldier.id);
  });

  it("a dog's bite names the dog", () => {
    const w = mk([at('guard', 10.5), at('dog', 2.3)]);
    const dog = w.enemies.find((e) => e.kind === 'dog')!;
    w.player.health = 1000;
    enemyAttack(w, dog);
    const hits = playerHits(takeEvents(w));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.by).toBe(dog.id);
  });

  it("the boss's pistol names the boss", () => {
    const w = createWorld(parseLevel(BOSS_ARENA_LEVEL), 4, DEFAULT_LOADOUT);
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    expect(firstHit(w, boss)[0]!.by).toBe(boss.id);
  });

  it('a real fight: every player hit carries the id of the enemy that attacked', () => {
    const w = mk([at('guard', 4.5), at('dog', 2.3)]);
    for (const e of w.enemies) chasing(w, e);
    w.player.health = 1e9;
    const hits = playerHits(run(w, 60 * 4));
    const ids = new Set(w.enemies.map((e) => e.id));
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(ids.has(h.by!)).toBe(true);
    expect(new Set(hits.map((h) => h.by))).toEqual(ids);
  });

  it('damagePlayer without `by` leaves the key out', () => {
    const w = mk([]);
    damagePlayer(w, 5);
    const ev = takeEvents(w);
    expect(ev).toEqual([{ t: 'hit', target: 'player', dmg: 5 }]);
    expect('by' in ev[0]!).toBe(false);
    damagePlayer(w, 3, 7);
    expect(takeEvents(w)).toEqual([{ t: 'hit', target: 'player', dmg: 3, by: 7 }]);
  });

  it('god mode: attacks emit no hit, with or without `by`', () => {
    const w = mk([at('dog', 2.3), at('guard', 3.5)]);
    w.player.god = true;
    for (let i = 0; i < 50; i++) for (const e of w.enemies) enemyAttack(w, e);
    damagePlayer(w, 5, 0);
    expect(playerHits(takeEvents(w))).toEqual([]);
    expect(w.player.health).toBe(100);
  });
});
