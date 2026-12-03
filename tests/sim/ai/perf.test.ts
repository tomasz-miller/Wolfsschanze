import { describe, expect, it } from 'vitest';
import { parseLevel } from '../../../src/level/parse';
import type { LevelObject } from '../../../src/level/types';
import { findPath } from '../../../src/sim/ai/pathfind';
import { updateEnemies } from '../../../src/sim/ai/fsm';
import { DEFAULT_LOADOUT, createWorld } from '../../../src/sim/world';

/** Local measurement only: run with `BENCH=1 npx vitest run tests/sim/ai/perf.test.ts --reporter=verbose`. */
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const ON = env?.BENCH === '1';

/** size x size maze-ish level: rows of walls with alternating gaps, so paths wind. */
function bigLevel(size: number) {
  const grid: string[] = [];
  for (let y = 0; y < size; y++) {
    let row = '';
    for (let x = 0; x < size; x++) {
      const border = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      const wallRow = y % 4 === 0 && !border && ((y / 4) % 2 === 0 ? x !== size - 2 : x !== 1);
      row += border || wallRow ? '#' : '.';
    }
    grid.push(row);
  }
  return grid;
}

describe.skipIf(!ON)('AI benchmark (not asserted in CI)', () => {
  it('updateEnemies with 3 chasing enemies, and worst-case findPath', () => {
    // 32x32: the winding route from the bottom row to the top row stays under the 2000-node cap.
    const grid = bigLevel(32);
    const objects: LevelObject[] = [
      { type: 'enemy', kind: 'guard', x: 5.5, y: 29.5, facing: 'N' },
      { type: 'enemy', kind: 'soldier', x: 15.5, y: 29.5, facing: 'N' },
      { type: 'enemy', kind: 'dog', x: 26.5, y: 29.5, facing: 'N' },
    ];
    const level = parseLevel({ id: 'b', name: 'B', grid, objects, player: { x: 2, y: 2, facing: 'E' } });
    const w = createWorld(level, 1, DEFAULT_LOADOUT);
    for (const e of w.enemies) {
      e.state = 'chase';
      e.lastSeen = { ...w.player.pos };
    }
    const tick = (i: number): void => {
      // Keep the target moving so the enemies repath whenever REPATH_INTERVAL allows.
      w.player.pos = { x: 2.5 + (i % 25), y: 1.5 };
      for (const e of w.enemies) e.lastSeen = { ...w.player.pos };
      updateEnemies(w);
      w.events = [];
    };
    for (let i = 0; i < 120; i++) tick(i); // warm-up (JIT)
    const ticks = 600;
    const t0 = performance.now();
    let worst = 0;
    for (let i = 120; i < 120 + ticks; i++) {
      const s = performance.now();
      tick(i);
      worst = Math.max(worst, performance.now() - s);
    }
    const per = (performance.now() - t0) / ticks;
    console.log(`states: ${w.enemies.map((e) => e.state).join(', ')}`);
    console.log(`updateEnemies, 3 chasing: ${(per * 1000).toFixed(1)} us/tick mean, worst tick ${(worst * 1000).toFixed(1)} us`);

    const one = (to: { x: number; y: number }, cap: number) => {
      const n = 200;
      const s = performance.now();
      let r: unknown = null;
      for (let i = 0; i < n; i++) r = findPath(w, { x: 1.5, y: 29.5 }, to, cap);
      return { us: ((performance.now() - s) / n) * 1000, found: r !== null };
    };
    const full = one({ x: 29.5, y: 1.5 }, 2000);
    console.log(`findPath across the 32x32 maze: ${full.us.toFixed(1)} us/call (found ${full.found})`);
    const big = createWorld(parseLevel({ id: 'c', name: 'C', grid: bigLevel(64), objects: [], player: { x: 2, y: 2, facing: 'E' } }), 1, DEFAULT_LOADOUT);
    const n = 200;
    const s = performance.now();
    let found = false;
    for (let i = 0; i < n; i++) found = findPath(big, { x: 1.5, y: 62.5 }, { x: 62.5, y: 1.5 }) !== null;
    console.log(`findPath hitting the 2000-node cap (64x64 maze): ${(((performance.now() - s) / n) * 1000).toFixed(1)} us/call (found ${found})`);
    expect(per).toBeGreaterThan(0);
  });
});
