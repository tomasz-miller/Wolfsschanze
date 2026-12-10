import { describe, expect, it } from 'vitest';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import { SCREEN_H, SCREEN_W, createFramebuffer } from '../../src/render/framebuffer';
import { buildTextures } from '../../src/render/textures';
import { buildGuard } from '../../src/art/guard';

/** Local measurement only: run with `BENCH=1 npx vitest run tests/render/perf.test.ts --reporter=verbose`. */
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const ON = env?.BENCH === '1';

describe.skipIf(!ON)('render pipeline benchmark (not asserted in CI)', () => {
  it('120 frames per viewpoint on TEST_LEVEL', () => {
    const level = parseLevel(TEST_LEVEL);
    const world = createWorld(level, 1, DEFAULT_LOADOUT);
    const baked = bakeLighting(level);
    const tex = buildTextures(1);
    const art = { guard: buildGuard() };
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    const views = [
      { x: 3.5, y: 2.5, a: 0 },
      { x: 9.5, y: 2.5, a: 0 },
      { x: 16.5, y: 2.5, a: Math.PI },
    ];
    const t0 = performance.now();
    bakeLighting(level);
    console.log(`bake: ${(performance.now() - t0).toFixed(2)} ms`);
    for (const v of views) {
      world.player.pos = { x: v.x, y: v.y };
      world.player.angle = v.a;
      for (let i = 0; i < 40; i++) renderView(fb, world, tex, baked, i / 60, [], 1, art);
      const start = performance.now();
      for (let i = 0; i < 120; i++) renderView(fb, world, tex, baked, 2 + i / 60, [], 1, art);
      const ms = (performance.now() - start) / 120;
      console.log(`view (${v.x},${v.y}) angle ${v.a.toFixed(2)}: ${ms.toFixed(3)} ms/frame`);
      expect(ms).toBeGreaterThan(0);
    }
  });
});
