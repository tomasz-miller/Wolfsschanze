import { describe, expect, it } from 'vitest';
import { buildDecor } from '../../src/art/decor';
import { buildEnemyArt } from '../../src/art/enemies';
import { buildItems } from '../../src/art/items';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { HEALTH_WARN, HUD_WARN, drawHud } from '../../src/render/hud';
import { buildTextures } from '../../src/render/textures';
import type { Player } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const HUD_START = VIEW_H * SCREEN_W;
const SENTINEL = 0x12345678;
const level = parseLevel(TEST_LEVEL);

function player(over: Partial<Player> = {}): Player {
  return { ...createWorld(level, 1, DEFAULT_LOADOUT).player, ...over };
}

function hud(p: Player, name = TEST_LEVEL.name): Uint32Array {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.out.fill(SENTINEL);
  drawHud(fb, p, name);
  return fb.out.slice(HUD_START);
}

function count(px: Uint32Array, v: number): number {
  let n = 0;
  for (const p of px) if (p === v) n++;
  return n;
}

describe('drawHud', () => {
  it('writes every HUD row, opaque, and nothing above it', () => {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    fb.out.fill(SENTINEL);
    drawHud(fb, player(), TEST_LEVEL.name);
    for (let i = 0; i < HUD_START; i++) if (fb.out[i] !== SENTINEL) throw new Error(`view pixel ${i} written`);
    for (let i = HUD_START; i < fb.out.length; i++) expect(fb.out[i]! >>> 24).toBe(0xff);
  });

  it('is the same in a lit spot, a dark spot and in alarm, whatever the gamma', () => {
    const tex = buildTextures(1);
    const baked = bakeLighting(level);
    const art = { ...buildEnemyArt(), items: buildItems(), decor: buildDecor() };
    const p = player();
    const shots: [number, number, number, boolean, number][] = [
      [3.5, 2.5, Math.PI, false, 1], // left room, lit
      [15.5, 6.5, -Math.PI / 2, false, 0.6], // dark lower area
      [3.5, 2.5, Math.PI, true, 1.8], // alarm
    ];
    const huds = shots.map(([x, y, a, alarm, gamma]) => {
      const world = createWorld(level, 1, DEFAULT_LOADOUT);
      world.player.pos = { x, y };
      world.player.angle = a;
      world.alarm.active = alarm;
      const fb = createFramebuffer(SCREEN_W, SCREEN_H);
      renderView(fb, world, tex, baked, 0.5, [], gamma, art);
      drawHud(fb, p, TEST_LEVEL.name);
      return { view: fb.out.slice(0, HUD_START), hud: fb.out.slice(HUD_START) };
    });
    expect(huds[1]!.view).not.toEqual(huds[0]!.view);
    expect(huds[2]!.view).not.toEqual(huds[0]!.view);
    expect(huds[1]!.hud).toEqual(huds[0]!.hud);
    expect(huds[2]!.hud).toEqual(huds[0]!.hud);
    expect(hud(p)).toEqual(huds[0]!.hud);
  });

  it('changes with health, ammo, weapon, keys and level name', () => {
    const base = hud(player());
    const variants: Partial<Player>[] = [
      { health: 99 },
      { ammo: 7 },
      { current: 'knife' },
      { weapons: ['knife', 'pistol', 'lmg'], current: 'lmg' },
      { current: 'hmg' },
      { keys: { brass: true, iron: false } },
      { keys: { brass: false, iron: true } },
    ];
    const seen = new Set([base.join()]);
    for (const v of variants) {
      const h = hud(player(v));
      expect(h, JSON.stringify(v)).not.toEqual(base);
      seen.add(h.join());
    }
    expect(seen.size).toBe(variants.length + 1);
    expect(hud(player(), 'Another Level')).not.toEqual(base);
  });

  it('draws health in the warning colour only below HEALTH_WARN', () => {
    expect(HEALTH_WARN).toBe(25);
    expect(count(hud(player({ health: 100 })), HUD_WARN)).toBe(0);
    expect(count(hud(player({ health: HEALTH_WARN })), HUD_WARN)).toBe(0);
    expect(count(hud(player({ health: HEALTH_WARN - 1 })), HUD_WARN)).toBeGreaterThan(20);
    expect(count(hud(player({ health: 1 })), HUD_WARN)).toBeGreaterThan(10);
  });
});
