import { describe, expect, it } from 'vitest';
import { buildGuard } from '../../src/art/guard';
import { parseLevel } from '../../src/level/parse';
import type { Camera } from '../../src/render/raycast';
import { WALK_FRAME_DIST, enemySpriteDraws } from '../../src/render/sprites';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const ART = { guard: buildGuard() };
/** Camera west of the guard looking east; the guard faces west, towards the camera: front view, not mirrored. */
const CAM: Camera = { pos: { x: 1.5, y: 1.5 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };

function world() {
  return createWorld(
    parseLevel({
      id: 't',
      name: 'T',
      grid: ['#########', '#.......#', '#########'],
      objects: [{ type: 'enemy', kind: 'guard', x: 6.5, y: 1.5, facing: 'W' }],
      player: { x: 1, y: 1, facing: 'E' },
    }),
    1,
    DEFAULT_LOADOUT,
  );
}

describe('enemy walk cycle', () => {
  const front = ART.guard.views.front;

  it('the guard art has a standing frame and walk frames', () => {
    expect(front.length).toBeGreaterThan(1);
  });

  it('a standing enemy uses frame 0', () => {
    const w = world();
    w.enemies[0]!.walk = 1.234;
    expect(enemySpriteDraws(w, CAM, ART)[0]!.sprite).toBe(front[0]);
  });

  it('a moving enemy cycles walk frames 1..n-1 by distance walked', () => {
    const w = world();
    const e = w.enemies[0]!;
    e.moved = true;
    const n = front.length;
    for (let k = 0; k < 2 * n; k++) {
      e.walk = (k + 0.5) * WALK_FRAME_DIST;
      expect(enemySpriteDraws(w, CAM, ART)[0]!.sprite).toBe(front[1 + (k % (n - 1))]);
    }
  });

  it('a dead enemy keeps its last death frame', () => {
    const w = world();
    const e = w.enemies[0]!;
    e.moved = true;
    e.state = 'dead';
    expect(enemySpriteDraws(w, CAM, ART)[0]!.sprite).toBe(ART.guard.death[ART.guard.death.length - 1]);
  });
});
