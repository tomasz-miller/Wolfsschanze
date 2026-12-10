import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import type { LevelObject } from '../../src/level/types';
import { updateDoors } from '../../src/sim/doors';
import { DOOR_HOLD, DOOR_PASSABLE_OPEN } from '../../src/sim/tuning';
import type { Command } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const USE: Command = { ...IDLE, use: true };
const TICKS_OPEN = 31; // 0.5 s at 60 Hz plus margin
const TICKS_HOLD = Math.ceil(DOOR_HOLD * 60) + 2;

function corridor(cell: string, objects: LevelObject[] = [], px = 1) {
  const grid = ['#######', `#.${cell}...#`, '#######'];
  return createWorld(
    parseLevel({ id: 't', name: 'T', grid, objects, player: { x: px, y: 1, facing: 'E' } }),
    1,
    DEFAULT_LOADOUT,
  );
}

function run(w: ReturnType<typeof createWorld>, n: number, cmd: Command = IDLE): void {
  for (let i = 0; i < n; i++) step(w, cmd);
}

describe('doors', () => {
  it('use opens door', () => {
    const w = corridor('D');
    step(w, USE);
    expect(w.doors[0]!.state).toBe('opening');
    expect(takeEvents(w)).toContainEqual({ t: 'door', x: 2, y: 1, open: true });
    run(w, TICKS_OPEN);
    expect(w.doors[0]!.open).toBe(1);
    expect(w.doors[0]!.state).toBe('open');
    expect(w.doors[0]!.open).toBeGreaterThanOrEqual(DOOR_PASSABLE_OPEN);
  });

  it('door opens in about 0.5 s', () => {
    const w = corridor('D');
    step(w, USE);
    run(w, 28);
    expect(w.doors[0]!.state).toBe('opening');
    run(w, 4);
    expect(w.doors[0]!.state).toBe('open');
  });

  it('use on an open door only resets the hold timer', () => {
    const w = corridor('D');
    step(w, USE);
    run(w, TICKS_OPEN);
    run(w, 120);
    const before = w.doors[0]!.timer;
    step(w, USE);
    expect(w.doors[0]!.state).toBe('open');
    expect(w.doors[0]!.timer).toBeGreaterThan(before);
  });

  it('use on a closing door reopens it', () => {
    const w = corridor('D');
    step(w, USE);
    run(w, TICKS_OPEN + TICKS_HOLD);
    expect(w.doors[0]!.state).toBe('closing');
    step(w, USE);
    expect(w.doors[0]!.state).toBe('opening');
  });

  it('door auto-closes after hold', () => {
    const w = corridor('D');
    step(w, USE);
    run(w, TICKS_OPEN);
    takeEvents(w);
    run(w, TICKS_HOLD);
    expect(takeEvents(w)).toContainEqual({ t: 'door', x: 2, y: 1, open: false });
    run(w, TICKS_OPEN);
    expect(w.doors[0]!.open).toBe(0);
    expect(w.doors[0]!.state).toBe('closed');
  });

  it('door stays open while the player stands in it', () => {
    const w = corridor('D');
    step(w, USE);
    run(w, TICKS_OPEN);
    w.player.pos.x = 2.5;
    run(w, TICKS_HOLD + 120);
    expect(w.doors[0]!.state).toBe('open');
    w.player.pos.x = 1.5;
    run(w, 3);
    expect(w.doors[0]!.state).toBe('closing');
  });

  it('door stays open while an alive enemy is in it, closes if the enemy is dead', () => {
    const w = corridor('D', [{ type: 'enemy', kind: 'guard', x: 4.5, y: 1.5, facing: 'W' }]);
    w.enemies[0]!.pos.x = 2.5; // parser forbids placing it inside the door tile
    step(w, USE);
    run(w, TICKS_OPEN + TICKS_HOLD + 120);
    expect(w.doors[0]!.state).toBe('open');
    w.enemies[0]!.state = 'dead';
    run(w, 3);
    expect(w.doors[0]!.state).toBe('closing');
  });

  it('closing door reopens when someone enters it', () => {
    const w = corridor('D');
    step(w, USE);
    run(w, TICKS_OPEN + TICKS_HOLD);
    expect(w.doors[0]!.state).toBe('closing');
    w.player.pos.x = 2.5;
    updateDoors(w);
    expect(w.doors[0]!.state).toBe('opening');
  });

  it('locked door emits locked without key', () => {
    const w = corridor('B');
    step(w, USE);
    expect(takeEvents(w)).toEqual([{ t: 'locked', key: 'brass' }]);
    expect(w.doors[0]!.state).toBe('closed');
  });

  it('wrong key does not open an iron door', () => {
    const w = corridor('I');
    w.player.keys.brass = true;
    step(w, USE);
    expect(takeEvents(w)).toEqual([{ t: 'locked', key: 'iron' }]);
    expect(w.doors[0]!.state).toBe('closed');
  });

  it('locked door opens with key and the key is kept', () => {
    const w = corridor('B');
    w.player.keys.brass = true;
    step(w, USE);
    expect(w.doors[0]!.state).toBe('opening');
    expect(takeEvents(w)).toEqual([{ t: 'door', x: 2, y: 1, open: true }]);
    expect(w.player.keys.brass).toBe(true);
  });
});
