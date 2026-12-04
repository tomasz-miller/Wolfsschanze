import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { updateAlarm } from '../../src/sim/alarm';
import { hashWorld } from '../../src/sim/hash';
import { AMMO_MAX, BURST_SHOTS, BURST_THRESHOLD, BURST_WINDOW } from '../../src/sim/tuning';
import type { Command, Loadout, SimEvent, WeaponId, World } from '../../src/sim/types';
import { IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const FIRE: Command = { ...IDLE, fire: true };
const BURST_TICKS = BURST_WINDOW * 60;

// A hall without an alarm switch; the enemy in its north-east corner hears every shot.
const HALL = ['############', '#..........#', '#..........#', '#..........#', '############'];
// Two rooms joined by a closed door; an enemy in the east room hears nothing from the west room.
const ROOMS = ['#############', '#.....#.....#', '#.....D.....#', '#.....#.....#', '#############'];

const ARMED = (current: WeaponId): Loadout => ({
  health: 100,
  ammo: AMMO_MAX,
  weapons: ['knife', 'pistol', 'lmg', 'hmg'],
  current,
});

function mk(grid: string[], objects: LevelObject[], current: WeaponId, seed = 9): World {
  const w = createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { x: 1, y: 2, facing: 'E' } }),
    seed,
    ARMED(current),
  );
  w.player.god = true;
  w.player.angle = Math.PI / 2; // into the south wall
  return w;
}

const guard = (x: number, y: number): LevelObject => ({ type: 'enemy', kind: 'guard', x, y, facing: 'E' });

function run(w: World, n: number, cmd: Command = IDLE): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    step(w, cmd);
    out.push(...takeEvents(w));
  }
  return out;
}

const shots = (ev: SimEvent[]) => ev.filter((e) => e.t === 'shot' && e.by === 'player').length;
const alarms = (ev: SimEvent[]) => ev.filter((e) => e.t === 'alarm');

/** Holds the trigger until `n` player shots have been fired; returns the events of those ticks. */
function hold(w: World, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  let fired = 0;
  for (let guardTicks = 0; fired < n; guardTicks++) {
    if (guardTicks > 1000) throw new Error('weapon stopped firing');
    const ev = run(w, 1, FIRE);
    fired += shots(ev);
    out.push(...ev);
  }
  return out;
}

/** Fires `n` pistol shots `every` ticks apart (a press, then released until the next one). */
function clicks(w: World, n: number, every: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    out.push(...run(w, 1, FIRE));
    out.push(...run(w, every - 1));
  }
  return out;
}

describe('per-weapon burst threshold (Task 15d)', () => {
  it('owner-tuned thresholds: pistol 6 (= BURST_SHOTS), lmg 16, hmg 24', () => {
    expect(BURST_THRESHOLD).toEqual({ pistol: 6, lmg: 16, hmg: 24 });
    expect(BURST_THRESHOLD.pistol).toBe(BURST_SHOTS);
    expect(BURST_SHOTS).toBe(6);
    expect(BURST_WINDOW).toBe(3);
  });

  it('15 lmg shots do not trigger the alarm, the 16th does', () => {
    const w = mk(HALL, [guard(9.5, 1.5)], 'lmg');
    const first = hold(w, 15);
    expect(shots(first)).toBe(15);
    expect(alarms(first)).toEqual([]);
    expect(w.alarm.active).toBe(false);
    expect(w.tick).toBeLessThan(BURST_TICKS);
    const last = hold(w, 1);
    expect(alarms(last)).toEqual([{ t: 'alarm' }]);
    expect(w.alarm.active).toBe(true);
  });

  it('23 hmg shots do not trigger the alarm, the 24th does', () => {
    const w = mk(HALL, [guard(9.5, 1.5)], 'hmg');
    const first = hold(w, 23);
    expect(shots(first)).toBe(23);
    expect(alarms(first)).toEqual([]);
    expect(w.alarm.active).toBe(false);
    expect(w.tick).toBeLessThan(BURST_TICKS);
    const last = hold(w, 1);
    expect(alarms(last)).toEqual([{ t: 'alarm' }]);
    expect(w.alarm.active).toBe(true);
  });

  it('mixed fire: 3 pistol shots then lmg shots trigger it at the 8th lmg shot, not the 7th', () => {
    const w = mk(HALL, [guard(9.5, 1.5)], 'pistol');
    const pistol = clicks(w, 3, 16);
    expect(shots(pistol)).toBe(3);
    run(w, 1, { ...IDLE, select: 'lmg' });
    expect(w.player.current).toBe('lmg');
    const seven = hold(w, 7);
    expect(alarms(seven)).toEqual([]);
    expect(w.alarm.active).toBe(false);
    const eighth = hold(w, 1);
    expect(alarms(eighth)).toEqual([{ t: 'alarm' }]);
    expect(w.tick).toBeLessThan(BURST_TICKS);
  });

  it('short lmg bursts spread over more than BURST_WINDOW do not trigger it', () => {
    const w = mk(HALL, [guard(9.5, 1.5)], 'lmg');
    const ev: SimEvent[] = [];
    for (let i = 0; i < 4; i++) {
      ev.push(...hold(w, 6));
      ev.push(...run(w, 100));
    }
    expect(shots(ev)).toBe(24);
    expect(alarms(ev)).toEqual([]);
    expect(w.alarm.active).toBe(false);
  });

  it('a heavy hmg burst nobody hears does not trigger it', () => {
    const w = mk(ROOMS, [guard(10.5, 2.5)], 'hmg');
    const ev = hold(w, 30);
    expect(alarms(ev)).toEqual([]);
    expect(w.alarm.active).toBe(false);
    expect(w.playerShots.every((s) => !s.heard)).toBe(true);
  });

  it('records the burst weight of an automatic shot and omits it for a pistol shot', () => {
    const w = mk(ROOMS, [guard(10.5, 2.5)], 'pistol');
    run(w, 1, FIRE);
    run(w, 19, { ...IDLE, select: 'lmg' }); // past the pistol cooldown
    run(w, 1, FIRE);
    run(w, 19, { ...IDLE, select: 'hmg' });
    run(w, 1, FIRE);
    expect(w.playerShots).toEqual([
      { tick: 0, heard: false },
      { tick: 20, heard: false, weight: BURST_SHOTS / 16 },
      { tick: 40, heard: false, weight: BURST_SHOTS / 24 },
    ]);
    expect('weight' in w.playerShots[0]!).toBe(false);
  });

  it('hashWorld covers the burst weight', () => {
    const a = mk(HALL, [], 'pistol');
    const b = mk(HALL, [], 'pistol');
    a.playerShots.push({ tick: 0, heard: true, weight: 0.375 });
    b.playerShots.push({ tick: 0, heard: true, weight: 0.25 });
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });

  it('a threshold whose weights do not sum exactly still triggers at the threshold', () => {
    // 22 additions of 6/22 sum to 5.9999999999999964 in floating point.
    const w = mk(HALL, [], 'pistol');
    for (let i = 0; i < 21; i++) w.playerShots.push({ tick: 0, heard: true, weight: BURST_SHOTS / 22 });
    updateAlarm(w);
    expect(w.alarm.active).toBe(false);
    w.playerShots.push({ tick: 0, heard: true, weight: BURST_SHOTS / 22 });
    updateAlarm(w);
    expect(w.alarm.active).toBe(true);
  });
});
