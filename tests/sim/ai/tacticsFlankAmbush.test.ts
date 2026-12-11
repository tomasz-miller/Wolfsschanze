import { describe, expect, it } from 'vitest';
import { angleTo, normAngle } from '../../../src/core/math';
import type { Vec2 } from '../../../src/core/math';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { damageEnemy } from '../../../src/sim/ai/combat';
import { setState, startChase } from '../../../src/sim/ai/state';
import type { ActiveOrder, Aggression, Enemy, OrderId, World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step } from '../../../src/sim/world';

// An open room (x 1..13, y 1..9) with a sealed pocket at (1,11) for the player.
const ROOM = [
  '###############',
  ...Array.from({ length: 9 }, () => '#.............#'),
  '###############',
  '#.#############',
  '###############',
];
// Two rooms split by a wall at x 6: a brass door at (6,2), unlocked doors at (6,5) and (6,8); pocket at (1,10).
const DOORS = [
  '#############',
  '#.....#.....#',
  '#.....B.....#',
  '#.....#.....#',
  '#.....#.....#',
  '#.....D.....#',
  '#.....#.....#',
  '#.....#.....#',
  '#.....D.....#',
  '#############',
  '#.###########',
  '#############',
];
// An open hall without doors, with a sealed two-tile pocket below it.
const POCKET_HALL = [
  '################',
  '#..............#',
  '#..............#',
  '#..............#',
  '################',
  '#..#############',
  '################',
];

function mk(grid: string[], objects: LevelObject[], player: Vec2): World {
  const level = parseLevel({ id: 't', name: 'T', grid, objects, player: { ...player, facing: 'W' } });
  const w = createWorld(level, 5, DEFAULT_LOADOUT);
  w.player.god = true;
  return w;
}

const guard = (x: number, y: number, facing: 'N' | 'E' | 'S' | 'W' = 'E'): LevelObject => ({ type: 'enemy', kind: 'guard', x, y, facing });
const tileOf = (p: Vec2): [number, number] => [Math.floor(p.x), Math.floor(p.y)];
const facing = (e: Enemy, at: Vec2): number => Math.abs(normAngle(e.angle - angleTo(e.pos, at)));

/** Chase with `lastSeen` set; a huge cooldown keeps the guard from shooting unless the test wants it. */
function fight(e: Enemy, lastSeen: Vec2, cooldown = 1e9): void {
  startChase(e);
  e.lastSeen = { ...lastSeen };
  e.cooldown = cooldown;
}

function give(e: Enemy, kind: OrderId, extra: Partial<ActiveOrder> = {}, aggression: Aggression = 1): void {
  e.order = { kind, aggression, until: 1e9, ...extra };
}

function pair(a: Enemy, b: Enemy): void {
  a.partner = b.id;
  b.partner = a.id;
}

function run(w: World, n: number): void {
  for (let i = 0; i < n; i++) step(w, IDLE);
}

describe('flank and ambush orders in the FSM (Task 3b)', () => {
  it('flank goes to the far side of lastSeen from the partner', () => {
    const seen = { x: 7.5, y: 5.5 };
    const flank = (partnerAt: Vec2): Enemy => {
      const w = mk(ROOM, [guard(partnerAt.x, partnerAt.y, 'S'), guard(7.5, 9.5)], { x: 1.5, y: 11.5 });
      const [b, a] = [w.enemies[0]!, w.enemies[1]!];
      pair(a, b);
      fight(a, seen);
      give(a, 'flank');
      run(w, 400);
      expect(a.state).toBe('chase');
      expect(a.order?.kind).toBe('flank');
      expect(facing(a, seen)).toBeLessThan(1e-9);
      return a;
    };
    // Partner west of lastSeen: the flanker ends east of it (ties along the ray go row-major, so the nearest one).
    const east = flank({ x: 2.5, y: 5.5 });
    expect(tileOf(east.pos)).toEqual([9, 5]);
    expect(east.order?.target).toEqual({ x: 9.5, y: 5.5 });
    // Partner east: west of it, the first tile in row-major order on that ray, 5 tiles out.
    const west = flank({ x: 12.5, y: 5.5 });
    expect(tileOf(west.pos)).toEqual([2, 5]);
  });

  it('flank of a lone enemy, or one whose partner is dead, goes to the far side from itself', () => {
    const seen = { x: 7.5, y: 5.5 };
    const lone = mk(ROOM, [guard(2.5, 5.5)], { x: 1.5, y: 11.5 });
    const g = lone.enemies[0]!;
    fight(g, seen);
    give(g, 'flank');
    run(lone, 400);
    expect(tileOf(g.pos)).toEqual([9, 5]);

    // The dead partner stands east, which would send it west; dead, it is ignored.
    const w = mk(ROOM, [guard(2.5, 5.5), guard(12.5, 5.5)], { x: 1.5, y: 11.5 });
    const [a, b] = [w.enemies[0]!, w.enemies[1]!];
    pair(a, b);
    damageEnemy(w, b.id, 1000);
    fight(a, seen);
    give(a, 'flank');
    run(w, 400);
    expect(tileOf(a.pos)).toEqual([9, 5]);
  });

  it('flank with no candidate becomes push in place; without lastSeen it is dropped', () => {
    // lastSeen in the sealed pocket: no reachable tile sees it.
    const w = mk(POCKET_HALL, [guard(4.5, 2.5)], { x: 1.5, y: 5.5 });
    const g = w.enemies[0]!;
    fight(g, { x: 2.5, y: 5.5 });
    give(g, 'flank', { until: 5000 }, 2);
    run(w, 1);
    expect(g.order).toEqual({ kind: 'push', aggression: 2, until: 5000 });

    const s = mk(POCKET_HALL, [guard(4.5, 2.5)], { x: 1.5, y: 5.5 });
    const h = s.enemies[0]!;
    setState(h, 'search');
    h.lastSeen = undefined;
    give(h, 'flank');
    run(s, 1);
    expect(h.order).toBeUndefined();
  });

  it('ambush waits beside the nearest unlocked door, facing it', () => {
    // lastSeen in the east room by the lower door: of the two unlocked doors that one is nearer.
    const w = mk(DOORS, [guard(2.5, 5.5)], { x: 1.5, y: 10.5 });
    const g = w.enemies[0]!;
    fight(g, { x: 9.5, y: 8.5 });
    give(g, 'ambush');
    run(w, 300);
    // Two tiles from the door on the guard's (west) side, along the door's axis.
    expect(tileOf(g.pos)).toEqual([4, 8]);
    expect(g.order?.kind).toBe('ambush');
    expect(g.order?.target).toEqual({ x: 4.5, y: 8.5 });
    const door = { x: 6.5, y: 8.5 };
    expect(facing(g, door)).toBeLessThan(1e-9);
    expect(g.state).toBe('chase');
    // It waits there.
    run(w, 60);
    expect(tileOf(g.pos)).toEqual([4, 8]);
    expect(facing(g, door)).toBeLessThan(1e-9);
  });

  it('ambush ignores a locked door and picks the nearest unlocked one, one tile off when two is taken', () => {
    // lastSeen by the brass door at (6,2), held open so it is walkable, within 8 steps of the guard (6) and the
    // nearest door to lastSeen (3 steps, against 6 for (6,5)): only the lock rules it out, so the unlocked door at
    // (6,5) is the nearest the guard may use.
    const w = mk(DOORS, [guard(2.5, 4.5)], { x: 1.5, y: 10.5 });
    const brass = w.doors.find((d) => d.lock === 'brass')!;
    Object.assign(brass, { state: 'open', open: 1, timer: 0 });
    const g = w.enemies[0]!;
    fight(g, { x: 9.5, y: 2.5 });
    give(g, 'ambush');
    run(w, 300);
    expect(g.order?.target).toEqual({ x: 4.5, y: 5.5 });
    expect(tileOf(g.pos)).toEqual([4, 5]);

    // Another guard stands on the 2-tile spot: it waits 1 tile from the door.
    const t = mk(DOORS, [guard(2.5, 7.5), guard(4.5, 5.5, 'N')], { x: 1.5, y: 10.5 });
    const h = t.enemies[0]!;
    fight(h, { x: 9.5, y: 2.5 });
    give(h, 'ambush');
    run(t, 1);
    expect(h.order?.target).toEqual({ x: 5.5, y: 5.5 });
  });

  it('ambush with no door is dropped: vanilla chase', () => {
    const make = (): World => {
      const w = mk(POCKET_HALL, [guard(2.5, 2.5)], { x: 1.5, y: 5.5 });
      fight(w.enemies[0]!, { x: 12.5, y: 2.5 });
      return w;
    };
    const plain = make();
    const ordered = make();
    const g = ordered.enemies[0]!;
    give(g, 'ambush');
    run(plain, 1);
    run(ordered, 1);
    expect(g.order).toBeUndefined();
    expect(g.pos).toEqual(plain.enemies[0]!.pos);
    run(plain, 120);
    run(ordered, 120);
    expect(g.pos).toEqual(plain.enemies[0]!.pos);
    expect(g.state).toBe(plain.enemies[0]!.state);
  });

  it('ambush ends on sight of the player, on the way and while waiting', () => {
    // On the way: the player stands in the open in front of it.
    const make = (): World => {
      const w = mk(DOORS, [guard(2.5, 5.5)], { x: 4.5, y: 3.5 });
      fight(w.enemies[0]!, { x: 9.5, y: 8.5 });
      w.enemies[0]!.angle = angleTo(w.enemies[0]!.pos, w.player.pos);
      return w;
    };
    const plain = make();
    const ordered = make();
    const g = ordered.enemies[0]!;
    give(g, 'ambush');
    run(plain, 1);
    run(ordered, 1);
    expect(g.order).toBeUndefined();
    expect(g.pos).toEqual(plain.enemies[0]!.pos);

    // Waiting: the player steps between it and the door.
    const w = mk(DOORS, [guard(2.5, 5.5)], { x: 1.5, y: 10.5 });
    const h = w.enemies[0]!;
    fight(h, { x: 9.5, y: 8.5 });
    give(h, 'ambush');
    run(w, 300);
    expect(h.order?.kind).toBe('ambush');
    w.player.pos = { x: 5.5, y: 8.5 };
    run(w, 1);
    expect(h.order).toBeUndefined();

    // A ready cooldown: the shot comes first and the order lasts that tick, then it is over.
    const r = mk(DOORS, [guard(2.5, 5.5)], { x: 4.5, y: 3.5 });
    const k = r.enemies[0]!;
    fight(k, { x: 9.5, y: 8.5 }, 0);
    k.angle = angleTo(k.pos, r.player.pos);
    give(k, 'ambush');
    run(r, 1);
    expect(k.state).toBe('attack');
    expect(k.order?.kind).toBe('ambush');
    run(r, 1);
    expect(k.order).toBeUndefined();
  });

  it('a flank or ambush target that cannot be reached falls back to vanilla chase, not a freeze', () => {
    for (const kind of ['flank', 'ambush'] as const) {
      const make = (): World => {
        const w = mk(POCKET_HALL, [guard(4.5, 1.5)], { x: 14.5, y: 1.5 });
        fight(w.enemies[0]!, { x: 14.5, y: 1.5 });
        return w;
      };
      const plain = make();
      const ordered = make();
      const g = ordered.enemies[0]!;
      // A target already worked out that has since become unreachable: the sealed pocket.
      give(g, kind, { target: { x: 1.5, y: 5.5 }, ...(kind === 'ambush' ? { face: { x: 2.5, y: 5.5 } } : {}) });
      run(plain, 1);
      run(ordered, 1);
      expect(g.order, kind).toBeUndefined();
      expect(g.pos.x, kind).toBeGreaterThan(4.5);
      expect(g.pos, kind).toEqual(plain.enemies[0]!.pos);
      run(plain, 60);
      run(ordered, 60);
      expect(g.pos, kind).toEqual(plain.enemies[0]!.pos);
    }
  });
});
