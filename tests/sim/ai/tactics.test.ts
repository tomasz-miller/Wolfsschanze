import { describe, expect, it } from 'vitest';
import { routeEvents, type AudioSink } from '../../../src/audio/audioSystem';
import { DT } from '../../../src/core/fixedStep';
import { createRng } from '../../../src/core/rng';
import { BOSS_ARENA_LEVEL } from '../../../src/level/levels';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { ORDER_IDS, applyAdvice, squadOf, squads } from '../../../src/sim/ai/tactics';
import { hashWorld } from '../../../src/sim/hash';
import { ORDER_TTL } from '../../../src/sim/tuning';
import type { AiState, Enemy, SimEvent, SquadAdvice, World } from '../../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../../src/sim/world';
import { GOLDEN_HASH, runVanilla } from '../vanillaRun';

// A closed hall: guards 0 and 1 are one tile apart (alert partners), guard 2 stands alone far east.
const HALL = ['##############', '#............#', '#............#', '#............#', '##############'];
const GUARDS: LevelObject[] = [
  { type: 'enemy', kind: 'guard', x: 2.5, y: 1.5, facing: 'S' },
  { type: 'enemy', kind: 'guard', x: 3.5, y: 1.5, facing: 'S' },
  { type: 'enemy', kind: 'guard', x: 11.5, y: 3.5, facing: 'W' },
];

function mk(seed = 5): World {
  const level = parseLevel({ id: 't', name: 'T', grid: HALL, objects: GUARDS, player: { x: 6, y: 2, facing: 'E' } });
  return createWorld(level, seed, DEFAULT_LOADOUT);
}

const enemy = (w: World, id: number): Enemy => w.enemies.find((e) => e.id === id)!;
const setStates = (w: World, states: Record<number, AiState>): void => {
  for (const [id, s] of Object.entries(states)) enemy(w, Number(id)).state = s;
};
const only = (order: string, aggression: [number, number, number] = [0, 1, 0]) =>
  ({ order: { [order]: 1 }, aggression }) as Omit<SquadAdvice, 'squad'>;
const orderEvents = (events: SimEvent[]): SimEvent[] => events.filter((e) => e.t === 'orderChosen');

describe('squad advice (Task 2)', () => {
  it('no advice leaves the world untouched', () => {
    for (const which of ['level1', 'test'] as const) {
      const plain = runVanilla(which).world;
      const empty = runVanilla(which, { tactics: () => [] }).world;
      const absent = runVanilla(which, { tactics: () => undefined }).world;
      expect(hashWorld(empty)).toBe(GOLDEN_HASH[which]);
      expect(hashWorld(absent)).toBe(GOLDEN_HASH[which]);
      expect(empty.rng.getState()).toBe(plain.rng.getState());
      expect(absent.rng.getState()).toBe(plain.rng.getState());
      expect(empty.enemies.some((e) => e.order !== undefined)).toBe(false);
    }
  });

  it('advice for an unknown or idle squad is ignored', () => {
    const w = mk();
    // Everyone stands: no squad is in a fight.
    expect(squads(w)).toEqual([]);
    const before = hashWorld(w);
    applyAdvice(w, [{ squad: 0, ...only('push') }, { squad: 2, ...only('flank') }, { squad: 99, ...only('push') }]);
    expect(hashWorld(w)).toBe(before);
    expect(w.events).toEqual([]);

    // Squad 0 fights; advice for the idle lone guard (2) and an unknown id is still ignored.
    setStates(w, { 0: 'chase' });
    expect(squads(w)).toEqual([0]);
    const rngBefore = w.rng.getState();
    applyAdvice(w, [{ squad: 2, ...only('push') }, { squad: 1, ...only('push') }, { squad: -1, ...only('push') }]);
    expect(w.rng.getState()).toBe(rngBefore);
    expect(w.events).toEqual([]);
    expect(w.enemies.every((e) => e.order === undefined)).toBe(true);
  });

  it('invalid probabilities are ignored, valid ones are normalised', () => {
    // Order sums to 0 after dropping NaN, Infinity, negative and unknown keys: no draw, no event.
    const w = mk();
    setStates(w, { 0: 'chase', 1: 'search' });
    const rng0 = w.rng.getState();
    const bad = { hold: Number.NaN, push: Number.POSITIVE_INFINITY, flank: -1, charge: 5 } as SquadAdvice['order'];
    applyAdvice(w, [{ squad: 0, order: bad, aggression: [1, 1, 1] }]);
    expect(w.rng.getState()).toBe(rng0);
    expect(w.events).toEqual([]);
    expect(enemy(w, 0).order).toBeUndefined();

    // The same junk next to one valid weight: only `ambush` can be drawn, and its scale does not matter.
    applyAdvice(w, [{ squad: 0, order: { ...bad, ambush: 1e-9 }, aggression: [0, 0, 7] }]);
    expect(orderEvents(takeEvents(w))).toEqual([{ t: 'orderChosen', squad: 0, order: 'ambush' }]);
    expect(enemy(w, 0).order).toEqual({ kind: 'ambush', aggression: 2, until: w.tick + Math.round(ORDER_TTL / DT) });
    expect(enemy(w, 1).order).toEqual(enemy(w, 0).order);

    // Normalisation: the draw follows the cumulative distribution in ORDER_IDS order with one rng value each.
    const w2 = mk();
    setStates(w2, { 0: 'chase' });
    const seq = createRng(w2.rng.getState());
    for (let i = 0; i < 50; i++) {
      const ro = seq.next();
      const ra = seq.next();
      applyAdvice(w2, [{ squad: 0, order: { push: 30, flank: 10 }, aggression: [2, 2, 0] }]);
      const ev = orderEvents(takeEvents(w2));
      expect(ev).toEqual([{ t: 'orderChosen', squad: 0, order: ro < 0.75 ? 'push' : 'flank' }]);
      expect(enemy(w2, 0).order?.aggression).toBe(ra < 0.5 ? 0 : 1);
    }
    expect(w2.rng.getState()).toBe(seq.getState());
  });

  it('an invalid aggression defaults to normal without a draw', () => {
    for (const aggression of [[0, 0, 0], [1, 1], [Number.NaN, -2, Number.POSITIVE_INFINITY], undefined]) {
      const w = mk();
      setStates(w, { 0: 'chase' });
      const seq = createRng(w.rng.getState());
      seq.next(); // the order draw only
      applyAdvice(w, [{ squad: 0, order: { flank: 1 }, aggression } as unknown as SquadAdvice]);
      expect(w.rng.getState()).toBe(seq.getState());
      expect(enemy(w, 0).order).toMatchObject({ kind: 'flank', aggression: 1 });
    }
  });

  it('only the first advice for a squad counts; hold clears orders', () => {
    const w = mk();
    setStates(w, { 0: 'attack', 1: 'pain' });
    const seq = createRng(w.rng.getState());
    applyAdvice(w, [
      { squad: 0, ...only('raiseAlarm') },
      { squad: 0, ...only('fallBack') },
    ]);
    seq.next();
    seq.next();
    expect(w.rng.getState()).toBe(seq.getState());
    expect(orderEvents(takeEvents(w))).toEqual([{ t: 'orderChosen', squad: 0, order: 'raiseAlarm' }]);
    expect(enemy(w, 0).order?.kind).toBe('raiseAlarm');
    expect(enemy(w, 1).order?.kind).toBe('raiseAlarm');

    applyAdvice(w, [{ squad: 0, ...only('hold') }]);
    expect(orderEvents(takeEvents(w))).toEqual([{ t: 'orderChosen', squad: 0, order: 'hold' }]);
    expect(enemy(w, 0).order).toBeUndefined();
    expect(enemy(w, 1).order).toBeUndefined();
    // Cleared with delete, so no `order: undefined` key reaches hashWorld.
    expect('order' in enemy(w, 0)).toBe(false);
  });

  it('same seed and same advice stream give the same hash', () => {
    let draws = 0;
    const advise = (world: World, tick: number): SquadAdvice[] | undefined => {
      if (tick % 90 !== 0) return undefined;
      const out = squads(world).map((squad, k) => ({
        squad,
        order: { hold: 1, push: 2 + k, flank: 1, ambush: 1, fallBack: 1, raiseAlarm: 1 },
        aggression: [1, 2, 1] as [number, number, number],
      }));
      draws += out.length;
      return out;
    };
    const a = runVanilla('level1', { tactics: advise }).world;
    const drawsA = draws;
    const b = runVanilla('level1', { tactics: advise }).world;
    expect(drawsA).toBeGreaterThan(0);
    expect(hashWorld(b)).toBe(hashWorld(a));
    // The advice was really applied: it consumed the world rng.
    expect(hashWorld(a)).not.toBe(GOLDEN_HASH.level1);
  });

  it('a dead member gets no order; the living partner does', () => {
    const w = mk();
    expect(enemy(w, 0).partner).toBe(1);
    expect(squadOf(w, enemy(w, 1))).toBe(0);
    expect(squadOf(w, enemy(w, 2))).toBe(2);
    setStates(w, { 0: 'dead', 1: 'chase', 2: 'stand' });
    expect(squads(w)).toEqual([0]);
    expect(squadOf(w, enemy(w, 1))).toBe(0);
    applyAdvice(w, [{ squad: 0, ...only('flank') }]);
    expect(enemy(w, 0).order).toBeUndefined();
    expect(enemy(w, 1).order?.kind).toBe('flank');
    expect(enemy(w, 2).order).toBeUndefined();

    // A member on duty in a fighting squad gets nothing either.
    const v = mk();
    setStates(v, { 0: 'alerted', 1: 'patrol' });
    applyAdvice(v, [{ squad: 0, ...only('push') }]);
    expect(enemy(v, 0).order?.kind).toBe('push');
    expect(enemy(v, 1).order).toBeUndefined();
  });

  it('boss and boss dogs are never in squads', () => {
    const w = createWorld(parseLevel(BOSS_ARENA_LEVEL), 4, DEFAULT_LOADOUT);
    w.player.pos = { x: 7.5, y: 4.5 };
    for (let i = 0; i < 5; i++) {
      step(w, IDLE);
      takeEvents(w);
    }
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    const dogs = w.enemies.filter((e) => e.owner === boss.id);
    expect(boss.state).not.toBe('stand');
    expect(dogs.length).toBeGreaterThan(0);
    expect(dogs.every((d) => d.state === 'chase')).toBe(true);
    expect(squads(w)).toEqual([]);
    const before = hashWorld(w);
    const all = ORDER_IDS.map(() => 1);
    applyAdvice(
      w,
      [boss, ...dogs].map((e) => ({
        squad: e.id,
        order: Object.fromEntries(ORDER_IDS.map((id, k) => [id, all[k]])),
        aggression: [1, 1, 1],
      })),
    );
    expect(hashWorld(w)).toBe(before);
    expect(w.events).toEqual([]);
  });

  it('orderChosen makes no sound', () => {
    const calls: string[] = [];
    const sink: AudioSink = {
      play: (id) => void calls.push(id),
      playSample: (id) => void calls.push(id),
      loop: (id) => void calls.push(id),
      setVolume: () => undefined,
      unlock: () => undefined,
    };
    routeEvents([{ t: 'orderChosen', squad: 0, order: 'push' }], mk(), sink, () => 0);
    expect(calls).toEqual([]);
  });
});
