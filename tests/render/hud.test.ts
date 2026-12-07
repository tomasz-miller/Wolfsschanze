import { describe, expect, it } from 'vitest';
import { buildDecor } from '../../src/art/decor';
import { buildEnemyArt } from '../../src/art/enemies';
import { buildItems } from '../../src/art/items';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import { HUD_H, SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import {
  HEALTH_WARN,
  HUD_PORTRAIT,
  HUD_WARN,
  HUD_WEAPON_SLOTS,
  ICON_EMPTY,
  ICON_MISSING,
  ICON_OWNED,
  ICON_SELECTED,
  ICON_SLASH,
  WINCE_SEC,
  WinceTracker,
  drawHud,
} from '../../src/render/hud';
import type { HudRect } from '../../src/render/hud';
import { buildTextures } from '../../src/render/textures';
import type { Player, SimEvent, WeaponId } from '../../src/sim/types';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const HUD_START = VIEW_H * SCREEN_W;
const SENTINEL = 0x12345678;
const level = parseLevel(TEST_LEVEL);
const ALL: WeaponId[] = ['knife', 'pistol', 'lmg', 'hmg'];

function player(over: Partial<Player> = {}): Player {
  return { ...createWorld(level, 1, DEFAULT_LOADOUT).player, ...over };
}

/** The whole packed frame after drawHud alone. */
function frame(p: Player, wince = false): Uint32Array {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.out.fill(SENTINEL);
  drawHud(fb, p, wince);
  return fb.out;
}

function hud(p: Player, wince = false): Uint32Array {
  return frame(p, wince).slice(HUD_START);
}

function region(out: Uint32Array, r: HudRect): Uint32Array {
  const px = new Uint32Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) px[y * r.w + x] = out[(r.y + y) * SCREEN_W + r.x + x]!;
  return px;
}

function count(px: Uint32Array, v: number): number {
  let n = 0;
  for (const p of px) if (p === v) n++;
  return n;
}

const portrait = (health: number, wince = false): string => region(frame(player({ health }), wince), HUD_PORTRAIT).join();
const slot = (p: Player, id: WeaponId): Uint32Array => region(frame(p), HUD_WEAPON_SLOTS[id]);

describe('drawHud', () => {
  it('is a 24 px bar under the 160 view rows', () => {
    expect([SCREEN_W, SCREEN_H, VIEW_H, HUD_H]).toEqual([320, 184, 160, 24]);
  });

  it('writes every HUD row, opaque, and nothing above it', () => {
    const out = frame(player());
    for (let i = 0; i < HUD_START; i++) if (out[i] !== SENTINEL) throw new Error(`view pixel ${i} written`);
    expect(out.length - HUD_START).toBe(SCREEN_W * 24);
    for (let i = HUD_START; i < out.length; i++) expect(out[i]! >>> 24).toBe(0xff);
  });

  it('is the same in a lit spot, a dark spot and in alarm, whatever the gamma', () => {
    const tex = buildTextures(1);
    const baked = bakeLighting(level);
    const art = { ...buildEnemyArt(), items: buildItems(), decor: buildDecor() };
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
      drawHud(fb, world.player);
      return { view: fb.out.slice(0, HUD_START), hud: fb.out.slice(HUD_START) };
    });
    expect(huds[1]!.view).not.toEqual(huds[0]!.view);
    expect(huds[2]!.view).not.toEqual(huds[0]!.view);
    expect(huds[1]!.hud).toEqual(huds[0]!.hud);
    expect(huds[2]!.hud).toEqual(huds[0]!.hud);
    expect(hud(player())).toEqual(huds[0]!.hud);
  });

  it('changes with health, ammo, weapon and keys', () => {
    const base = hud(player());
    const variants: Partial<Player>[] = [
      { health: 99 },
      { ammo: 7 },
      { current: 'knife' },
      { weapons: ['knife', 'pistol', 'lmg'] },
      { weapons: ['knife', 'pistol', 'lmg'], current: 'lmg' },
      { weapons: ALL, current: 'hmg' },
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
  });

  it('draws health in the warning colour only below HEALTH_WARN', () => {
    expect(HEALTH_WARN).toBe(25);
    expect(count(hud(player({ health: 100 })), HUD_WARN)).toBe(0);
    expect(count(hud(player({ health: HEALTH_WARN })), HUD_WARN)).toBe(0);
    expect(count(hud(player({ health: HEALTH_WARN - 1 })), HUD_WARN)).toBeGreaterThan(20);
    expect(count(hud(player({ health: 1 })), HUD_WARN)).toBeGreaterThan(10);
  });
});

describe('HUD portrait', () => {
  it('fits the bar', () => {
    expect(HUD_PORTRAIT.y).toBeGreaterThan(VIEW_H);
    expect(HUD_PORTRAIT.y + HUD_PORTRAIT.h).toBeLessThanOrEqual(SCREEN_H);
    expect(HUD_PORTRAIT.h).toBeGreaterThanOrEqual(20);
  });

  it('has one frame per health stage and a dead frame', () => {
    const bands: [number, number][] = [
      [100, 80],
      [79, 60],
      [59, 40],
      [39, 20],
      [19, 1],
    ];
    const frames = bands.map(([hi, lo]) => {
      expect(portrait(lo), `${hi}..${lo}`).toBe(portrait(hi));
      return portrait(hi);
    });
    frames.push(portrait(0));
    expect(new Set(frames).size).toBe(6);
    expect(portrait(-5)).toBe(portrait(0));
  });

  it('winces at every stage while alive, and never when dead', () => {
    const winces = [100, 70, 50, 30, 10].map((h) => {
      expect(portrait(h, true), String(h)).not.toBe(portrait(h));
      return portrait(h, true);
    });
    expect(new Set(winces).size).toBe(5);
    expect(portrait(0, true)).toBe(portrait(0));
  });

  it('touches nothing outside its slot', () => {
    const a = frame(player({ health: 100 }));
    const b = frame(player({ health: 100 }), true);
    const { x, y, w, h } = HUD_PORTRAIT;
    for (let i = 0; i < a.length; i++) {
      const px = i % SCREEN_W;
      const py = Math.floor(i / SCREEN_W);
      if (px >= x && px < x + w && py >= y && py < y + h) continue;
      if (a[i] !== b[i]) throw new Error(`pixel ${px},${py} differs`);
    }
  });
});

describe('WinceTracker', () => {
  const HIT: SimEvent = { t: 'hit', target: 'player', dmg: 8 };

  it('is on for WINCE_SEC of render time after a hit on the player', () => {
    expect(WINCE_SEC).toBe(0.3);
    const w = new WinceTracker();
    expect(w.active(5)).toBe(false);
    w.track([HIT], 5);
    expect(w.active(5)).toBe(true);
    expect(w.active(5.29)).toBe(true);
    expect(w.active(5.3)).toBe(false);
    expect(w.active(9)).toBe(false);
  });

  it('ignores hits on enemies and other events, and a new hit restarts it', () => {
    const w = new WinceTracker();
    w.track([{ t: 'hit', target: 3, dmg: 8 }, { t: 'exitLocked' }], 5);
    expect(w.active(5)).toBe(false);
    w.track([HIT], 5);
    w.track([HIT], 5.2);
    expect(w.active(5.45)).toBe(true);
    expect(w.active(5.5)).toBe(false);
  });
});

describe('HUD weapon icons', () => {
  it('has four slots in slot order, inside the bar, not overlapping', () => {
    let right = HUD_PORTRAIT.x + HUD_PORTRAIT.w;
    for (const id of ALL) {
      const r = HUD_WEAPON_SLOTS[id];
      expect(r.x, id).toBeGreaterThanOrEqual(right);
      expect(r.y, id).toBeGreaterThan(VIEW_H);
      expect(r.y + r.h, id).toBeLessThanOrEqual(SCREEN_H);
      right = r.x + r.w;
    }
    expect(right).toBeLessThanOrEqual(SCREEN_W);
  });

  it('draws the selected weapon bright, an owned one grey and a missing one as a dark silhouette', () => {
    const p = player({ weapons: ['knife', 'pistol', 'lmg'], current: 'lmg', ammo: 30 });
    const states: [WeaponId, number][] = [
      ['knife', ICON_OWNED],
      ['pistol', ICON_OWNED],
      ['lmg', ICON_SELECTED],
      ['hmg', ICON_MISSING],
    ];
    for (const [id, colour] of states) {
      const px = slot(p, id);
      expect(count(px, colour), id).toBeGreaterThan(15);
      for (const other of [ICON_SELECTED, ICON_OWNED, ICON_MISSING, ICON_EMPTY, ICON_SLASH]) {
        if (other !== colour) expect(count(px, other), `${id} ${other.toString(16)}`).toBe(0);
      }
    }
    // The silhouette of a weapon is the same pixels whatever its state (the icon is the top 9 rows of its slot).
    const bar = frame(p)[HUD_START + 2 * SCREEN_W]!;
    const shape = (px: Uint32Array): string => Array.from(px.slice(0, 9 * HUD_WEAPON_SLOTS.hmg.w), (v) => (v === bar ? '.' : '#')).join('');
    const owned = shape(slot(player({ weapons: ALL, current: 'knife' }), 'hmg'));
    expect(owned).toContain('#');
    expect(shape(slot(p, 'hmg'))).toBe(owned);
    expect(shape(slot(player({ weapons: ALL, current: 'hmg' }), 'hmg'))).toBe(owned);
  });

  it('marks every owned firearm with a red slash when the shared ammo is out, never the knife', () => {
    const p = player({ weapons: ALL, current: 'pistol', ammo: 0 });
    for (const id of ['pistol', 'lmg', 'hmg'] as const) {
      const px = slot(p, id);
      expect(count(px, ICON_SLASH), id).toBeGreaterThanOrEqual(4);
      expect(count(px, ICON_EMPTY), id).toBeGreaterThan(15);
      expect(count(px, ICON_OWNED), id).toBe(0);
    }
    const knife = slot(p, 'knife');
    expect(count(knife, ICON_SLASH)).toBe(0);
    expect(count(knife, ICON_OWNED)).toBeGreaterThan(15);
    // The selected one stays told apart from the others, and a missing one gets no slash.
    expect(slot(p, 'pistol')).not.toEqual(slot(player({ weapons: ALL, current: 'knife', ammo: 0 }), 'pistol'));
    const few = player({ weapons: ['knife', 'pistol'], current: 'knife', ammo: 0 });
    expect(count(slot(few, 'lmg'), ICON_SLASH)).toBe(0);
    expect(count(slot(few, 'lmg'), ICON_MISSING)).toBeGreaterThan(15);
    // With ammo back the slash is gone.
    expect(count(slot(player({ weapons: ALL, current: 'pistol', ammo: 1 }), 'lmg'), ICON_SLASH)).toBe(0);
  });
});
