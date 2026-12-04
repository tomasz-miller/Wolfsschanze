import { describe, expect, it } from 'vitest';
import { FP_FULLBRIGHT, FP_H, FP_W, buildFpWeapons } from '../../src/art/fpWeapons';
import { buildGuard } from '../../src/art/guard';
import { C, PALETTE } from '../../src/art/palette';
import type { Sprite } from '../../src/art/paperdoll';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import { CROSSHAIR_ARM, crosshairGap } from '../../src/render/crosshair';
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

describe('weapon aim (Task 12b)', () => {
  const FIREARMS = ['pistol', 'lmg', 'hmg'] as const;
  const CX = SCREEN_W / 2;
  const CY = VIEW_H / 2;

  function armed(id: (typeof FIREARMS)[number], firing: boolean) {
    const w = world();
    w.player.current = id;
    if (firing) {
      w.player.lastShotWeapon = id;
      w.player.lastShotTick = w.tick - 1;
    }
    return w;
  }

  /** Screen pixels drawWeaponView wrote (found through pixDist), with whether each is a muzzle-flash pixel. */
  function drawn(w: ReturnType<typeof world>, art: typeof ART, bob = NO_BOB) {
    const fb = createFramebuffer(SCREEN_W, SCREEN_H);
    fb.pixDist.fill(99);
    drawWeaponView(fb, w, art, [1, 1, 1], bob);
    const px: { x: number; y: number }[] = [];
    for (let y = 0; y < SCREEN_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) if (fb.pixDist[y * SCREEN_W + x] !== 99) px.push({ x, y });
    }
    return px;
  }

  /**
   * Where sprite pixel (0, 0) of a firearm frame lands on screen with zero bob, measured by drawing a sprite that has
   * only that pixel.
   */
  function origin(id: (typeof FIREARMS)[number], firing: boolean) {
    const px = new Uint8Array(FP_W * FP_H);
    px[0] = 1;
    const marker: Sprite = { w: FP_W, h: FP_H, px };
    const first = drawn(armed(id, firing), { ...ART, [id]: { idle: marker, fire: marker } })[0];
    if (!first) throw new Error('marker not drawn');
    return first;
  }

  /** A sprite point (fractional pixels) in continuous screen coordinates. */
  function toScreen(o: { x: number; y: number }, p: { x: number; y: number }) {
    return { x: o.x + p.x * FP_SCALE, y: o.y + p.y * FP_SCALE };
  }

  function axisOf(id: (typeof FIREARMS)[number]) {
    const { axis } = ART[id];
    if (!axis) throw new Error(`${id} has no barrel axis`);
    return axis;
  }

  const METAL: readonly number[] = [C.metal, C.metalLight, C.metalDark];
  const SKIN: readonly number[] = [C.skin, C.skinLight, C.skinShadow, C.skinDeep];

  function pixelsOf(s: Sprite, set: readonly number[]) {
    const out: { x: number; y: number }[] = [];
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (set.includes(s.px[y * s.w + x]!)) out.push({ x, y });
    return out;
  }

  /**
   * The barrel's top edge as drawn: for every column of the exported span, the top of the topmost metal pixel of the
   * idle sprite, in screen coordinates.
   */
  function topEdgePoints(id: (typeof FIREARMS)[number]) {
    const { topEdge, idle } = ART[id];
    if (!topEdge) throw new Error(`${id} has no top edge span`);
    const o = origin(id, false);
    const pts: { x: number; y: number }[] = [];
    for (let x = topEdge.x0; x <= topEdge.x1; x++) {
      let y = 0;
      while (y < FP_H && !METAL.includes(idle.px[y * FP_W + x]!)) y++;
      if (y === FP_H) throw new Error(`${id}: no metal in column ${x}`);
      pts.push(toScreen(o, { x: x + 0.5, y }));
    }
    return pts;
  }

  /** Least-squares line y = a + b x through the points. */
  function fit(pts: { x: number; y: number }[]) {
    const n = pts.length;
    const mx = pts.reduce((v, p) => v + p.x, 0) / n;
    const my = pts.reduce((v, p) => v + p.y, 0) / n;
    const b = pts.reduce((v, p) => v + (p.x - mx) * (p.y - my), 0) / pts.reduce((v, p) => v + (p.x - mx) ** 2, 0);
    return { a: my - b * mx, b };
  }

  it('every firearm exports its barrel axis, breech and muzzle both on gun metal; the knife has none', () => {
    for (const id of FIREARMS) {
      const { breech, muzzle } = axisOf(id);
      for (const p of [breech, muzzle]) {
        expect(METAL).toContain(ART[id].idle.px[Math.floor(p.y) * FP_W + Math.floor(p.x)]);
      }
      // A real direction: the two points are well apart.
      expect(Math.hypot(muzzle.x - breech.x, muzzle.y - breech.y)).toBeGreaterThan(8);
    }
    expect(ART.knife.axis).toBeUndefined();
    expect(ART.knife.topEdge).toBeUndefined();
  });

  it('the drawn barrel converges on the crosshair: a line fitted to its top-edge pixels passes within 2 px', () => {
    // Measured from the sprite's pixels, not from the rig: the crosshair pixel (CX, CY) has its centre at (+0.5, +0.5).
    const cx = CX + 0.5;
    const cy = CY + 0.5;
    for (const id of FIREARMS) {
      const pts = topEdgePoints(id);
      expect(pts.length).toBeGreaterThanOrEqual(8);
      const { a, b } = fit(pts);
      // The edge really runs down to the right, away from the crosshair.
      expect(b).toBeGreaterThan(0.2);
      for (const p of pts) expect(p.x).toBeGreaterThan(cx);
      const dist = Math.abs(a + b * cx - cy) / Math.hypot(1, b);
      expect(dist).toBeLessThanOrEqual(2);
      // The pixels really form a line: no bump (sight, hand, magazine) inside the span.
      for (const p of pts) expect(Math.abs(a + b * p.x - p.y)).toBeLessThanOrEqual(2.5);
    }
  });

  it('the exported axis agrees with the drawn barrel and points at the crosshair', () => {
    const cx = CX + 0.5;
    const cy = CY + 0.5;
    for (const id of FIREARMS) {
      const o = origin(id, false);
      const b = toScreen(o, axisOf(id).breech);
      const m = toScreen(o, axisOf(id).muzzle);
      const len = Math.hypot(m.x - b.x, m.y - b.y);
      expect(Math.abs((m.x - b.x) * (cy - b.y) - (m.y - b.y) * (cx - b.x)) / len).toBeLessThanOrEqual(2);
      expect((cx - m.x) * (m.x - b.x) + (cy - m.y) * (m.y - b.y)).toBeGreaterThan(0);
      // Same direction as the fitted pixel edge, within 6 degrees.
      const f = fit(topEdgePoints(id));
      expect(Math.abs(Math.atan2(m.y - b.y, m.x - b.x) - Math.atan2(-f.b, -1))).toBeLessThan((6 * Math.PI) / 180);
    }
  });

  it('the muzzle sits right of and below the crosshair, and the breech farther out still', () => {
    for (const id of FIREARMS) {
      const o = origin(id, false);
      const b = toScreen(o, axisOf(id).breech);
      const m = toScreen(o, axisOf(id).muzzle);
      expect(m.x).toBeGreaterThan(CX + 1);
      expect(m.y).toBeGreaterThan(CY + 1);
      expect(b.x).toBeGreaterThan(m.x);
      expect(b.y).toBeGreaterThan(m.y);
      expect(m.y).toBeLessThan(VIEW_H);
    }
  });

  it('the gun never covers the crosshair or its gap (idle and fire frames, flash aside)', () => {
    for (const id of FIREARMS) {
      const gap = crosshairGap(id);
      const reach = gap + CROSSHAIR_ARM;
      for (const firing of [false, true]) {
        // The flash is light, not gun: look at the frame without its fullbright pixels.
        const src = firing ? ART[id].fire : ART[id].idle;
        const solid: Sprite = { w: src.w, h: src.h, px: src.px.map((v) => (FP_FULLBRIGHT.includes(v) ? 0 : v)) };
        const px = drawn(armed(id, firing), { ...ART, [id]: { idle: solid, fire: solid } });
        expect(px.length).toBeGreaterThan(100);
        for (const { x, y } of px) {
          const dx = Math.abs(x - CX);
          const dy = Math.abs(y - CY);
          const onArms = (dx <= 1 && dy <= reach) || (dy <= 1 && dx <= reach);
          expect(onArms || dx * dx + dy * dy <= gap * gap).toBe(false);
        }
      }
    }
  });

  it('idle and fire frames share one placement, and the bob moves it', () => {
    for (const id of FIREARMS) expect(origin(id, true)).toEqual(origin(id, false));
    const px = new Uint8Array(FP_W * FP_H);
    px[0] = 1;
    const marker: Sprite = { w: FP_W, h: FP_H, px };
    const art = { ...ART, pistol: { idle: marker, fire: marker } };
    const still = drawn(armed('pistol', false), art)[0]!;
    const moved = drawn(armed('pistol', false), art, { dx: 4, dy: 3 })[0]!;
    expect(moved).toEqual({ x: still.x + 4, y: still.y + 3 });
  });

  it('every firearm frame reaches the bottom row of the view and stays inside the sprite box', () => {
    for (const id of FIREARMS) {
      for (const firing of [false, true]) {
        const px = drawn(armed(id, firing), ART);
        expect(Math.max(...px.map((p) => p.y))).toBe(VIEW_H - 1);
        // Nothing is cut off by the left, right or top edge of the sprite: those edge lines stay empty.
        const f = firing ? ART[id].fire : ART[id].idle;
        for (let y = 0; y < FP_H; y++) {
          expect(f.px[y * FP_W]).toBe(0);
          expect(f.px[y * FP_W + FP_W - 1]).toBe(0);
        }
        for (let x = 0; x < FP_W; x++) expect(f.px[x]).toBe(0);
      }
    }
  });

  it('the muzzle flash of the fire frame sits at the muzzle', () => {
    for (const id of FIREARMS) {
      const { muzzle, fire } = ART[id];
      if (!muzzle) throw new Error(`${id} has no muzzle point`);
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let y = 0; y < FP_H; y++) {
        for (let x = 0; x < FP_W; x++) {
          if (!FP_FULLBRIGHT.includes(fire.px[y * FP_W + x]!)) continue;
          sx += x;
          sy += y;
          n++;
        }
      }
      expect(n).toBeGreaterThan(0);
      expect(Math.hypot(sx / n - muzzle.x, sy / n - muzzle.y)).toBeLessThanOrEqual(4);
    }
  });

  it('no hand is near the muzzle flash: no skin pixel within 2 px of any flash pixel in a fire frame', () => {
    for (const id of FIREARMS) {
      const { fire } = ART[id];
      const flashPx = pixelsOf(fire, FP_FULLBRIGHT);
      const skin = pixelsOf(fire, SKIN);
      expect(flashPx.length).toBeGreaterThan(0);
      expect(skin.length).toBeGreaterThan(20);
      let min = Infinity;
      for (const s of skin) for (const f of flashPx) min = Math.min(min, Math.hypot(s.x - f.x, s.y - f.y));
      expect(min).toBeGreaterThan(2);
    }
  });

  it('long guns: the support hand grips well behind the muzzle (10 px or more along the barrel)', () => {
    for (const id of ['lmg', 'hmg'] as const) {
      const { muzzle } = ART[id];
      if (!muzzle) throw new Error(`${id} has no muzzle point`);
      for (const f of [ART[id].idle, ART[id].fire]) {
        const skin = pixelsOf(f, SKIN);
        // Two hands: skin both left of the breech (support hand) and under it (grip hand).
        expect(skin.some((p) => p.x < axisOf(id).breech.x - 2 && p.x > muzzle.x)).toBe(true);
        for (const p of skin) expect(Math.hypot(p.x - muzzle.x, p.y - muzzle.y)).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('the three firearms have distinct silhouettes and materials', () => {
    const count = (s: Sprite, set: readonly number[]) => pixelsOf(s, set).length;
    const span = (s: Sprite) => {
      const m = pixelsOf(s, METAL);
      return Math.max(...m.map((p) => p.x)) - Math.min(...m.map((p) => p.x));
    };
    const { pistol, lmg, hmg } = ART;
    const WOOD = [C.wood, C.woodDark];
    const BRASS = [C.buckle];
    // Materials: the LMG shows a wooden stock (the others only the sliver of grip under the hand), and only the HMG
    // shows brass (its belt).
    expect(count(lmg.idle, WOOD)).toBeGreaterThanOrEqual(count(pistol.idle, WOOD) + 10);
    expect(count(hmg.idle, WOOD)).toBeLessThanOrEqual(count(pistol.idle, WOOD));
    expect(count(hmg.idle, BRASS)).toBeGreaterThanOrEqual(12);
    expect(count(lmg.idle, BRASS)).toBe(0);
    expect(count(pistol.idle, BRASS)).toBe(0);
    // Long guns are clearly longer than the pistol, and the HMG is clearly the heaviest.
    expect(span(lmg.idle)).toBeGreaterThanOrEqual(span(pistol.idle) + 10);
    expect(span(hmg.idle)).toBeGreaterThanOrEqual(span(pistol.idle) + 10);
    expect(count(hmg.idle, METAL)).toBeGreaterThanOrEqual(count(lmg.idle, METAL) * 1.4);
    expect(count(lmg.idle, METAL)).toBeGreaterThanOrEqual(count(pistol.idle, METAL) * 1.3);
    // The LMG's magazine hangs below its receiver: metal well below the barrel line just ahead of the breech end.
    const bottom = (s: Sprite, x: number) => pixelsOf(s, METAL).filter((p) => p.x === x).reduce((v, p) => Math.max(v, p.y), 0);
    const bx = Math.floor(axisOf('lmg').breech.x);
    let magBottom = 0;
    for (let x = bx - 12; x < bx; x++) magBottom = Math.max(magBottom, bottom(lmg.idle, x));
    expect(magBottom - axisOf('lmg').breech.y).toBeGreaterThanOrEqual(14);
    // Pairwise, the silhouettes differ in many pixels.
    const diff = (a: Sprite, b: Sprite) => a.px.reduce((v, p, i) => v + ((p !== 0) !== (b.px[i] !== 0) ? 1 : 0), 0);
    expect(diff(pistol.idle, lmg.idle)).toBeGreaterThan(200);
    expect(diff(pistol.idle, hmg.idle)).toBeGreaterThan(200);
    expect(diff(lmg.idle, hmg.idle)).toBeGreaterThan(120);
  });
});
