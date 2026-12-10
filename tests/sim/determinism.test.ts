import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng';
import { parseLevel } from '../../src/level/parse';
import { hashWorld } from '../../src/sim/hash';
import type { Command } from '../../src/sim/types';
import { DEFAULT_LOADOUT, IDLE, createWorld, step, takeEvents } from '../../src/sim/world';

const level = parseLevel({
  id: 't',
  name: 'T',
  grid: ['#########', '#...#...#', '#.D.P...#', '#...#.I.#', '#########'],
  objects: [
    { type: 'enemy', kind: 'guard', x: 5.5, y: 1.5, facing: 'W' },
    { type: 'pickup', kind: 'ammo', x: 1.5, y: 3.5 },
    { type: 'decor', sprite: 'table', x: 3.5, y: 3.5, solid: true },
  ],
  player: { x: 1, y: 1, facing: 'E' },
});

function randomCommands(n: number): Command[] {
  const r = createRng(777);
  const pick = (): -1 | 0 | 1 => (Math.floor(r.next() * 3) - 1) as -1 | 0 | 1;
  const out: Command[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ forward: pick(), strafe: pick(), turn: (r.next() - 0.5) * 0.2, fire: r.next() < 0.1, use: r.next() < 0.1 });
  }
  return out;
}

function simulate(seed: number, cmds: Command[]) {
  const w = createWorld(level, seed, DEFAULT_LOADOUT);
  for (const c of cmds) step(w, c);
  return w;
}

describe('determinism', () => {
  it('same seed and commands give same hash', () => {
    const cmds = randomCommands(1000);
    const a = simulate(42, cmds);
    const b = simulate(42, cmds);
    expect(hashWorld(a)).toBe(hashWorld(b));
    expect(hashWorld(a)).toMatch(/^[0-9a-f]{8}$/);
    expect(a.tick).toBe(1000);
  });

  it('different commands give different hash', () => {
    const cmds = randomCommands(200);
    const other = cmds.slice();
    other[100] = { ...IDLE, forward: 1, turn: 0.3 };
    expect(hashWorld(simulate(42, cmds))).not.toBe(hashWorld(simulate(42, other)));
  });

  it('different seed gives different rng state', () => {
    const a = createWorld(level, 1, DEFAULT_LOADOUT);
    const b = createWorld(level, 2, DEFAULT_LOADOUT);
    expect(a.rng.getState()).not.toBe(b.rng.getState());
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });

  it('hash covers enemy, door, grid and rng state; ignores events', () => {
    const w = createWorld(level, 1, DEFAULT_LOADOUT);
    const base = hashWorld(w);

    w.events.push({ t: 'alarm' });
    expect(hashWorld(w)).toBe(base);
    takeEvents(w);

    const enemy = w.enemies[0];
    const door = w.doors[0];
    if (!enemy || !door) throw new Error('fixture');

    enemy.health -= 1;
    expect(hashWorld(w)).not.toBe(base);
    enemy.health += 1;
    expect(hashWorld(w)).toBe(base);

    door.open = 0.5;
    expect(hashWorld(w)).not.toBe(base);
    door.open = 0;

    w.grid.setTile(4, 2, 'empty');
    expect(hashWorld(w)).not.toBe(base);
    w.grid.setTile(4, 2, 'pushwall');
    expect(hashWorld(w)).toBe(base);

    w.rng.next();
    expect(hashWorld(w)).not.toBe(base);
  });

  it('hash distinguishes tiny float differences', () => {
    const w = createWorld(level, 1, DEFAULT_LOADOUT);
    const base = hashWorld(w);
    w.player.pos.x += 1e-12;
    expect(hashWorld(w)).not.toBe(base);
  });
});
