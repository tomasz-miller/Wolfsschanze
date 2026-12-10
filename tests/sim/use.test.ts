import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../src/level/parse';
import { tryUse } from '../../src/sim/use';
import type { Command } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const USE: Command = { ...IDLE, use: true };

function lvl(grid: string[], px: number, py: number, facing: 'N' | 'E' | 'S' | 'W' = 'E') {
  return createWorld(parseLevel({ id: 't', name: 'T', grid, objects: [], player: { x: px, y: py, facing } }), 1, DEFAULT_LOADOUT);
}

describe('use', () => {
  it('elevator completes level', () => {
    const w = lvl(['####', '#.E#', '####'], 1, 1);
    step(w, USE);
    expect(w.status).toBe('complete');
    expect(takeEvents(w)).toContainEqual({ t: 'levelComplete' });
  });

  it('use with nothing ahead does nothing', () => {
    const w = lvl(['#######', '#.....#', '#####D#', '#######'], 1, 1);
    step(w, USE);
    expect(takeEvents(w)).toEqual([]);
    expect(w.status).toBe('playing');
  });

  it('target must be within range 1.0', () => {
    const w = lvl(['#######', '#..D..#', '#######'], 1, 1); // door entry at distance 1.5
    step(w, USE);
    expect(w.doors[0]!.state).toBe('closed');
    expect(takeEvents(w)).toEqual([]);
  });

  it('use hits a wall first and does nothing', () => {
    const w = lvl(['####', '#.##', '####'], 1, 1);
    tryUse(w);
    expect(takeEvents(w)).toEqual([]);
  });

  it('does not use when cmd.use is false', () => {
    const w = lvl(['####', '#.E#', '####'], 1, 1);
    step(w, IDLE);
    expect(w.status).toBe('playing');
  });
});
