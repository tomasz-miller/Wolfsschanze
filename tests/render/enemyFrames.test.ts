import { describe, expect, it } from 'vitest';
import { buildGuard } from '../../src/art/guard';
import { parseLevel } from '../../src/level/parse';
import type { Camera } from '../../src/render/raycast';
import { DEATH_FRAME_TICKS, ENEMY_FIRE_FRAME_TICKS, enemySpriteDraws } from '../../src/render/sprites';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const ART = { guard: buildGuard() };
const G = ART.guard;
/** Camera west of the guard looking east. */
const CAM: Camera = { pos: { x: 1.5, y: 1.5 }, dirX: 1, dirY: 0, planeX: -0, planeY: 0.66 };

/** A guard 5 tiles east of the camera, facing west (front view) unless `facing` says otherwise. */
function world(facing: 'N' | 'E' | 'S' | 'W' = 'W') {
  const w = createWorld(
    parseLevel({
      id: 't',
      name: 'T',
      grid: ['#########', '#.......#', '#########'],
      objects: [{ type: 'enemy', kind: 'guard', x: 6.5, y: 1.5, facing }],
      player: { x: 1, y: 1, facing: 'E' },
    }),
    1,
    DEFAULT_LOADOUT,
  );
  w.tick = 100;
  return w;
}

const draw = (w: ReturnType<typeof world>) => enemySpriteDraws(w, CAM, ART)[0]!;

describe('enemy shoot, pain and death frames (R12j)', () => {
  it('uses the brief constants', () => {
    expect(ENEMY_FIRE_FRAME_TICKS).toBe(6);
    expect(DEATH_FRAME_TICKS).toBe(8);
  });

  it('an attacking enemy shows the aim frame', () => {
    const w = world();
    w.enemies[0]!.state = 'attack';
    expect(draw(w).sprite).toBe(G.shoot[0]);
  });

  it('shows the fire frame for ENEMY_FIRE_FRAME_TICKS ticks after a shot, also back in chase', () => {
    const w = world();
    const e = w.enemies[0]!;
    e.state = 'chase';
    for (let k = 0; k <= ENEMY_FIRE_FRAME_TICKS; k++) {
      e.lastShotTick = w.tick - k;
      expect(draw(w).sprite, `k=${k}`).toBe(G.shoot[1]);
    }
    e.lastShotTick = w.tick - ENEMY_FIRE_FRAME_TICKS - 1;
    expect(draw(w).sprite).toBe(G.views.front[0]);
    e.moved = true;
    e.walk = 0.5;
    expect(G.views.front.slice(1)).toContain(draw(w).sprite);
  });

  it('the fire frame wins over the aim frame (a soldier between burst shots)', () => {
    const w = world();
    const e = w.enemies[0]!;
    e.state = 'attack';
    e.lastShotTick = w.tick - 2;
    expect(draw(w).sprite).toBe(G.shoot[1]);
  });

  it('an enemy in pain shows the pain frame', () => {
    const w = world();
    w.enemies[0]!.state = 'pain';
    expect(draw(w).sprite).toBe(G.pain);
  });

  it('death stages advance every DEATH_FRAME_TICKS ticks and the last stage is held', () => {
    const w = world();
    const e = w.enemies[0]!;
    e.state = 'dead';
    e.deathTick = w.tick;
    expect(draw(w).sprite).toBe(G.death[0]);
    w.tick = e.deathTick + DEATH_FRAME_TICKS - 1;
    expect(draw(w).sprite).toBe(G.death[0]);
    w.tick = e.deathTick + DEATH_FRAME_TICKS;
    expect(draw(w).sprite).toBe(G.death[1]);
    w.tick = e.deathTick + 2 * DEATH_FRAME_TICKS;
    expect(draw(w).sprite).toBe(G.death[2]);
    for (const t of [32, 33, 100, 10000]) {
      w.tick = e.deathTick + t;
      expect(draw(w).sprite, `t=${t}`).toBe(G.death[G.death.length - 1]);
    }
  });

  it('death wins over a recent shot', () => {
    const w = world();
    const e = w.enemies[0]!;
    e.state = 'dead';
    e.deathTick = w.tick;
    e.lastShotTick = w.tick;
    expect(draw(w).sprite).toBe(G.death[0]);
  });

  it('shoot, pain and death frames are never mirrored, even in a mirrored side view', () => {
    // Facing north, seen from the west: side view, mirrored.
    const w = world('N');
    const e = w.enemies[0]!;
    expect(draw(w).mirror).toBe(true);
    e.state = 'attack';
    expect(draw(w)).toMatchObject({ sprite: G.shoot[0], mirror: false });
    e.state = 'chase';
    e.lastShotTick = w.tick - 1;
    expect(draw(w)).toMatchObject({ sprite: G.shoot[1], mirror: false });
    e.lastShotTick = -1e9;
    e.state = 'pain';
    expect(draw(w)).toMatchObject({ sprite: G.pain, mirror: false });
    e.state = 'dead';
    e.deathTick = w.tick - 9;
    expect(draw(w)).toMatchObject({ sprite: G.death[1], mirror: false });
  });
});
