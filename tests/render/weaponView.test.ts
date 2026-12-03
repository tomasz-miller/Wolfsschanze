import { describe, expect, it } from 'vitest';
import { FP_FULLBRIGHT, FP_H, FP_W, buildFpWeapons } from '../../src/art/fpWeapons';
import { buildGuard } from '../../src/art/guard';
import { PALETTE } from '../../src/art/palette';
import type { Sprite } from '../../src/art/paperdoll';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { NOIR } from '../../src/render/lighting';
import { buildTextures } from '../../src/render/textures';
import { FIRE_FRAME_TICKS, FP_SCALE, WeaponBob, drawWeaponView, isFireFrame } from '../../src/render/weaponView';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const ART = buildFpWeapons();
const IDS = ['knife', 'pistol', 'lmg', 'hmg'] as const;
const NO_BOB = { dx: 0, dy: 0 };

function world() {
  return createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
}

function opaque(s: Sprite): number {
  let n = 0;
  for (const p of s.px) if (p !== 0) n++;
  return n;
}

describe('first-person weapon art', () => {
  it('every weapon has idle and fire frames of FP_W x FP_H with valid palette indices', () => {
    for (const id of IDS) {
      for (const f of [ART[id].idle, ART[id].fire]) {
        expect(f.w).toBe(FP_W);
        expect(f.h).toBe(FP_H);
        expect(f.px.length).toBe(FP_W * FP_H);
        for (const p of f.px) expect(p).toBeLessThan(PALETTE.length);
        expect(opaque(f)).toBeGreaterThan(100);
      }
      expect(ART[id].fire.px.some((v, i) => v !== ART[id].idle.px[i])).toBe(true);
    }
    expect(PALETTE.length).toBeLessThanOrEqual(48);
  });

  it('firearm fire frames carry a muzzle flash; the knife never does', () => {
    const hasFlash = (s: Sprite) => s.px.some((p) => FP_FULLBRIGHT.includes(p));
    for (const id of ['pistol', 'lmg', 'hmg'] as const) {
      expect(hasFlash(ART[id].fire)).toBe(true);
      expect(hasFlash(ART[id].idle)).toBe(false);
    }
    expect(hasFlash(ART.knife.idle) || hasFlash(ART.knife.fire)).toBe(false);
  });

  it('every frame reaches the bottom row (the arm comes from below the screen edge)', () => {
    for (const id of IDS) {
      for (const f of [ART[id].idle, ART[id].fire]) {
        let n = 0;
        for (let x = 0; x < f.w; x++) if (f.px[(f.h - 1) * f.w + x] !== 0) n++;
        expect(n).toBeGreaterThan(0);
      }
    }
  });
});

describe('weapon view', () => {
  it('shows the fire frame for FIRE_FRAME_TICKS ticks after an attack', () => {
    const w = world();
    expect(isFireFrame(w)).toBe(false);
    w.player.lastShotTick = 10;
    w.tick = 10;
    expect(isFireFrame(w)).toBe(false);
    for (let t = 11; t <= 10 + FIRE_FRAME_TICKS; t++) {
      w.tick = t;
      expect(isFireFrame(w)).toBe(true);
    }
    w.tick = 11 + FIRE_FRAME_TICKS;
    expect(isFireFrame(w)).toBe(false);
  });

  it('draws bottom-centred into view rows only and writes pixDist', () => {
    const w = world();
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    fb.pixDist.fill(99);
    drawWeaponView(fb, w, ART, [1, 1, 1], { dx: 0, dy: 40 }); // pushed down past the view edge
    let minX = SCREEN_W;
    let maxX = -1;
    let minY = SCREEN_H;
    for (let y = 0; y < SCREEN_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        const p = y * SCREEN_W + x;
        if (fb.pixDist[p] === 99) continue;
        expect(y).toBeLessThan(VIEW_H);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
      }
    }
    expect(maxX).toBeGreaterThan(minX);
    const left = (SCREEN_W - FP_W * FP_SCALE) / 2;
    expect(minX).toBeGreaterThanOrEqual(left);
    expect(maxX).toBeLessThan(left + FP_W * FP_SCALE);
    expect(minY).toBeGreaterThanOrEqual(VIEW_H - FP_H * FP_SCALE + 40);
  });

  it('is lit by the given light, clamped to NOIR.minSprite', () => {
    const w = world();
    const dark = createFramebuffer(SCREEN_W, SCREEN_H);
    const lit = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWeaponView(dark, w, ART, [0, 0, 0], NO_BOB);
    drawWeaponView(lit, w, ART, [NOIR.minSprite, NOIR.minSprite, NOIR.minSprite], NO_BOB);
    expect(Array.from(dark.rgb)).toEqual(Array.from(lit.rgb));
    expect(dark.rgb.some((v) => v > 0)).toBe(true);
  });

  it('firearm fire frame is brighter than idle under the same light', () => {
    const w = world();
    w.player.current = 'pistol';
    const sum = (fb: ReturnType<typeof createFramebuffer>) => fb.rgb.reduce((a, b) => a + b, 0);
    const idle = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWeaponView(idle, w, ART, [0.4, 0.4, 0.4], NO_BOB);
    w.player.lastShotTick = w.tick - 1;
    const fire = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWeaponView(fire, w, ART, [0.4, 0.4, 0.4], NO_BOB);
    expect(sum(fire)).toBeGreaterThan(sum(idle));
  });

  it('the fire frame after the last bullet still shows the firearm, not the knife', () => {
    const w = world();
    w.player.current = 'knife';
    w.player.lastShotWeapon = 'pistol';
    w.player.lastShotTick = w.tick - 1;
    const a = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWeaponView(a, w, ART, [0.5, 0.5, 0.5], NO_BOB);
    w.player.current = 'pistol';
    const b = createFramebuffer(SCREEN_W, SCREEN_H);
    drawWeaponView(b, w, ART, [0.5, 0.5, 0.5], NO_BOB);
    expect(Array.from(a.rgb)).toEqual(Array.from(b.rgb));
  });

  it('bob stays still while standing and sways while walking', () => {
    const bob = new WeaponBob();
    for (let i = 0; i <= 30; i++) expect(bob.update(2, 2, i / 60)).toEqual({ dx: 0, dy: 0 });
    let maxDx = 0;
    let maxDy = 0;
    for (let i = 0; i <= 90; i++) {
      const o = bob.update(2 + i * 0.05, 2, 0.5 + i / 60);
      maxDx = Math.max(maxDx, Math.abs(o.dx));
      maxDy = Math.max(maxDy, o.dy);
      expect(o.dy).toBeGreaterThanOrEqual(0);
    }
    expect(maxDx).toBeGreaterThan(2);
    expect(maxDy).toBeGreaterThan(1);
    // Standing still again: the sway settles.
    let last = { dx: 1, dy: 1 };
    for (let i = 0; i <= 60; i++) last = bob.update(6.5, 2, 2 + i / 60);
    expect(Math.abs(last.dx)).toBeLessThan(0.1);
    expect(last.dy).toBeLessThan(0.1);
  });

  it('bob ignores teleports (level restart)', () => {
    const bob = new WeaponBob();
    bob.update(2, 2, 0);
    expect(bob.update(20, 9, 1 / 60)).toEqual({ dx: 0, dy: 0 });
  });

  it('renderView draws the weapon only when given one', () => {
    const level = parseLevel(TEST_LEVEL);
    const w = createWorld(level, 1, DEFAULT_LOADOUT);
    w.player.pos = { x: 3.5, y: 2.5 };
    w.player.angle = 0;
    const baked = bakeLighting(level);
    const tex = buildTextures(1);
    const art = { guard: buildGuard() };
    const a = createFramebuffer(SCREEN_W, SCREEN_H);
    const b = createFramebuffer(SCREEN_W, SCREEN_H);
    renderView(a, w, tex, baked, 2, [], 1, art);
    renderView(b, w, tex, baked, 2, [], 1, art, { art: ART, bob: new WeaponBob() });
    let diff = 0;
    for (let i = 0; i < VIEW_H * SCREEN_W; i++) if (a.out[i] !== b.out[i]) diff++;
    expect(diff).toBeGreaterThan(500);
    // HUD rows untouched by the weapon view.
    for (let i = VIEW_H * SCREEN_W; i < SCREEN_H * SCREEN_W; i++) expect(b.out[i]).toBe(a.out[i]);
  });
});
