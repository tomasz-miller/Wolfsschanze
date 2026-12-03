import { describe, expect, it } from 'vitest';
import { buildGuard } from '../../src/art/guard';
import { TEST_LEVEL } from '../../src/level/levels';
import { parseLevel } from '../../src/level/parse';
import { bakeLighting } from '../../src/render/bake';
import { renderView } from '../../src/render/canvasRenderer';
import {
  CROSSHAIR_ARM,
  HIT_CONFIRM_SEC,
  HitConfirm,
  KILL_CONFIRM_SEC,
  crosshairGap,
  drawCrosshair,
} from '../../src/render/crosshair';
import type { HitMark } from '../../src/render/crosshair';
import { SCREEN_H, SCREEN_W, VIEW_H, createFramebuffer } from '../../src/render/framebuffer';
import { PLANE_LEN, cameraFromPlayer } from '../../src/render/raycast';
import { buildTextures } from '../../src/render/textures';
import type { SimEvent, WeaponId } from '../../src/sim/types';
import { WEAPONS } from '../../src/sim/weapons';
import { DEFAULT_LOADOUT, createWorld } from '../../src/sim/world';

const CX = SCREEN_W / 2;
const CY = VIEW_H / 2;
const FIREARMS = ['pistol', 'lmg', 'hmg'] as const;
const BLACK = 0xff000000;
const GREY = 0xff808080;
const WHITE = 0xffffffff;
const HIT: HitMark = { kill: false, strength: 1 };
const KILL: HitMark = { kill: true, strength: 1 };

function filled(abgr: number) {
  const fb = createFramebuffer(SCREEN_W, SCREEN_H);
  fb.out.fill(abgr);
  return fb;
}

function rgb(p: number): [number, number, number] {
  return [p & 255, (p >>> 8) & 255, (p >>> 16) & 255];
}

/** Indices of pixels that differ between two packed buffers. */
function changed(a: Uint32Array, b: Uint32Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push(i);
  return out;
}

function at(fb: { out: Uint32Array }, dx: number, dy: number): number {
  return fb.out[(CY + dy) * SCREEN_W + CX + dx]!;
}

/** Largest |dx| or |dy| from the view centre among the pixels drawCrosshair changed on a `bg` background. */
function reach(bg: number, weapon: WeaponId, hit: HitMark | null): { r: number; n: number } {
  const fb = filled(bg);
  drawCrosshair(fb, weapon, hit);
  let r = -1;
  let n = 0;
  for (let i = 0; i < fb.out.length; i++) {
    if (fb.out[i] === bg) continue;
    n++;
    r = Math.max(r, Math.abs((i % SCREEN_W) - CX), Math.abs(Math.floor(i / SCREEN_W) - CY));
    expect(Math.floor(i / SCREEN_W)).toBeLessThan(VIEW_H);
    expect(fb.out[i]! >>> 24).toBe(0xff); // stays opaque
  }
  return { r, n };
}

describe('crosshair gap', () => {
  it('is the projected half-spread of the weapon, at least 2 px', () => {
    for (const id of ['knife', ...FIREARMS] as const) {
      const px = (Math.tan(WEAPONS[id].spread / 2) * (SCREEN_W / 2)) / PLANE_LEN;
      expect(crosshairGap(id)).toBe(Math.max(2, Math.round(px)));
    }
    expect(crosshairGap('pistol')).toBe(3);
    expect(crosshairGap('lmg')).toBe(6);
    expect(crosshairGap('hmg')).toBe(10);
    expect(crosshairGap('knife')).toBe(2);
  });

  it('a hitscan at the edge of the spread cone projects inside the gap', () => {
    const w = createWorld(parseLevel(TEST_LEVEL), 1, DEFAULT_LOADOUT);
    w.player.angle = 0.7;
    const cam = cameraFromPlayer(w.player);
    for (const id of FIREARMS) {
      for (const side of [-1, 1]) {
        // The sim fires at angle +- spread/2 at most (sim/weapons.ts); project that ray like the raycaster does.
        const a = w.player.angle + (side * WEAPONS[id].spread) / 2;
        const rx = Math.cos(a);
        const ry = Math.sin(a);
        const det = cam.planeX * cam.dirY - cam.dirX * cam.planeY;
        const depth = (cam.planeX * ry - cam.planeY * rx) / det;
        const cameraX = (cam.dirY * rx - cam.dirX * ry) / det / depth;
        const offsetPx = (cameraX * SCREEN_W) / 2; // pixels from the aim line
        expect(Math.sign(offsetPx)).toBe(side);
        // Inside the gap, up to the half pixel the gap's rounding can cost.
        expect(Math.abs(offsetPx)).toBeLessThan(crosshairGap(id) + 0.5);
        expect(Math.abs(offsetPx)).toBeGreaterThan(crosshairGap(id) - 1);
      }
    }
  });
});

describe('crosshair', () => {
  for (const bg of [BLACK, GREY, WHITE]) {
    it(`a firearm draws only inside the box of radius gap + arm + 1 around the view centre (background ${bg.toString(16)})`, () => {
      for (const id of FIREARMS) {
        const { r, n } = reach(bg, id, null);
        expect(n).toBeGreaterThanOrEqual(4 * CROSSHAIR_ARM);
        expect(r).toBeLessThanOrEqual(crosshairGap(id) + CROSSHAIR_ARM + 1);
        // ...and the hit confirm stays inside it too.
        expect(reach(bg, id, KILL).r).toBeLessThanOrEqual(crosshairGap(id) + CROSSHAIR_ARM + 1);
      }
    });
  }

  it('is a plus with a gap that matches the weapon: arms start at the gap and are CROSSHAIR_ARM long', () => {
    for (const id of FIREARMS) {
      const fb = filled(BLACK);
      drawCrosshair(fb, id);
      const gap = crosshairGap(id);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        for (let i = 0; i < gap - 1; i++) expect(at(fb, dx * i, dy * i)).toBe(BLACK); // the gap is clear
        for (let i = gap; i < gap + CROSSHAIR_ARM; i++) expect(rgb(at(fb, dx * i, dy * i))[0]).toBeGreaterThan(100);
        expect(rgb(at(fb, dx * (gap + CROSSHAIR_ARM), dy * (gap + CROSSHAIR_ARM)))[0]).toBeLessThan(100);
      }
    }
  });

  it('the knife gets only a small dot', () => {
    const fb = filled(BLACK);
    drawCrosshair(fb, 'knife');
    expect(rgb(at(fb, 0, 0))[0]).toBeGreaterThan(100);
    expect(reach(BLACK, 'knife', null).r).toBeLessThanOrEqual(1);
    expect(reach(WHITE, 'knife', null).r).toBeLessThanOrEqual(1);
  });

  it('is a pale warm grey: never pure white, never red', () => {
    for (const id of ['knife', ...FIREARMS] as const) {
      for (const hit of [null, HIT, KILL]) {
        for (const bg of [BLACK, WHITE, GREY]) {
          const fb = filled(bg);
          drawCrosshair(fb, id, hit);
          for (let i = 0; i < fb.out.length; i++) {
            if (fb.out[i] === bg) continue;
            const [r, g, b] = rgb(fb.out[i]!);
            expect(r === 255 && g === 255 && b === 255).toBe(false);
            expect(r).toBeGreaterThanOrEqual(g);
            expect(g).toBeGreaterThanOrEqual(b);
            expect(r - b).toBeLessThan(60);
          }
        }
      }
    }
  });

  it('reads on light and dark backgrounds: light arms on black, a dark outline on white', () => {
    for (const id of FIREARMS) {
      const dark = filled(BLACK);
      drawCrosshair(dark, id);
      const light = filled(WHITE);
      drawCrosshair(light, id);
      let brightOnDark = 0;
      let darkOnLight = 0;
      for (let i = 0; i < VIEW_H * SCREEN_W; i++) {
        if (rgb(dark.out[i]!)[1] > 120) brightOnDark++;
        if (rgb(light.out[i]!)[1] < 150) darkOnLight++;
      }
      expect(brightOnDark).toBe(4 * CROSSHAIR_ARM);
      expect(darkOnLight).toBeGreaterThanOrEqual(4 * CROSSHAIR_ARM);
    }
  });

  it('blends over the underlying pixel instead of replacing it', () => {
    const a = filled(BLACK);
    const b = filled(0xff404040);
    drawCrosshair(a, 'pistol');
    drawCrosshair(b, 'pistol');
    const gap = crosshairGap('pistol');
    expect(rgb(at(b, gap, 0))[0]).toBeGreaterThan(rgb(at(a, gap, 0))[0]);
  });

  it('a hit adds four diagonal ticks, brighter than the arms; a kill makes them longer; they fade with strength', () => {
    const plain = filled(BLACK);
    const hit = filled(BLACK);
    const kill = filled(BLACK);
    const faded = filled(BLACK);
    drawCrosshair(plain, 'pistol');
    drawCrosshair(hit, 'pistol', HIT);
    drawCrosshair(kill, 'pistol', KILL);
    drawCrosshair(faded, 'pistol', { kill: false, strength: 0.4 });
    const arm = rgb(at(plain, crosshairGap('pistol'), 0))[0];
    const lit = (fb: typeof plain, dx: number, dy: number) => rgb(at(fb, dx, dy))[0];
    let hitTicks = 0;
    let killTicks = 0;
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      expect(lit(plain, 2 * sx, 2 * sy)).toBe(0);
      expect(lit(hit, 2 * sx, 2 * sy)).toBeGreaterThan(arm);
      expect(lit(faded, 2 * sx, 2 * sy)).toBeGreaterThan(0);
      expect(lit(faded, 2 * sx, 2 * sy)).toBeLessThan(lit(hit, 2 * sx, 2 * sy));
      for (let i = 1; i <= 6; i++) {
        if (lit(hit, i * sx, i * sy) > arm) hitTicks++;
        if (lit(kill, i * sx, i * sy) > arm) killTicks++;
      }
    }
    expect(hitTicks).toBe(8);
    expect(killTicks).toBe(12);
    // A kill is clearly heavier than a hit at 1x: thicker ticks, so at least 1.5x the lit pixels, and brighter ones.
    const litCount = (fb: typeof plain) => {
      let n = 0;
      for (let i = 0; i < fb.out.length; i++) if (rgb(fb.out[i]!)[0] > arm && plain.out[i] === BLACK) n++;
      return n;
    };
    expect(litCount(kill)).toBeGreaterThanOrEqual(litCount(hit) * 1.5);
    expect(lit(kill, 2, 2)).toBeGreaterThan(lit(hit, 2, 2));
    // Strength 0 draws no ticks at all.
    const none = filled(BLACK);
    drawCrosshair(none, 'pistol', { kill: true, strength: 0 });
    expect(changed(none.out, plain.out)).toEqual([]);
  });

  it('renderView draws it only when asked, after postProcess, for the weapon in hand, and never in the HUD rows', () => {
    const level = parseLevel(TEST_LEVEL);
    const w = createWorld(level, 1, DEFAULT_LOADOUT);
    const baked = bakeLighting(level);
    const tex = buildTextures(1);
    const art = { guard: buildGuard() };
    const off = createFramebuffer(SCREEN_W, SCREEN_H);
    const on = createFramebuffer(SCREEN_W, SCREEN_H);
    renderView(off, w, tex, baked, 2, [], 1, art);
    for (const id of ['knife', 'pistol', 'hmg'] as const) {
      w.player.current = id;
      renderView(on, w, tex, baked, 2, [], 1, art, undefined, { hit: HIT });
      const diff = changed(off.out, on.out);
      expect(diff.length).toBeGreaterThan(0);
      for (const i of diff) expect(Math.floor(i / SCREEN_W)).toBeLessThan(VIEW_H);
      // The float buffer is untouched: the crosshair exists only in the packed output.
      expect(Array.from(on.rgb.subarray(0, 3000))).toEqual(Array.from(off.rgb.subarray(0, 3000)));
      const exp = createFramebuffer(SCREEN_W, SCREEN_H);
      exp.out.set(off.out);
      drawCrosshair(exp, id, HIT);
      expect(changed(exp.out, on.out)).toEqual([]);
    }
  });
});

describe('hit confirm', () => {
  const hitOn = (target: number | 'player'): SimEvent => ({ t: 'hit', target, dmg: 10 });
  const EPS = 1e-6;

  it('shows nothing until an enemy is hit', () => {
    const h = new HitConfirm();
    expect(h.sample(0)).toBeNull();
    h.track([]);
    h.track([{ t: 'shot', by: 'player', weapon: 'pistol', pos: { x: 1, y: 1 } }]);
    expect(h.sample(1)).toBeNull();
  });

  it('a hit on an enemy shows from the next rendered frame for HIT_CONFIRM_SEC, then hides', () => {
    const h = new HitConfirm();
    h.track([hitOn(3)]);
    // The clock starts at the first frame that can show it, however late that frame is.
    expect(h.sample(10)).toEqual({ kill: false, strength: 1 });
    expect(h.sample(10 + HIT_CONFIRM_SEC * 0.4)).toEqual({ kill: false, strength: 1 });
    const late = h.sample(10 + HIT_CONFIRM_SEC * 0.9);
    expect(late?.strength).toBeGreaterThan(0);
    expect(late?.strength).toBeLessThan(0.5);
    expect(h.sample(10 + HIT_CONFIRM_SEC - EPS)).not.toBeNull();
    expect(h.sample(10 + HIT_CONFIRM_SEC + EPS)).toBeNull();
    expect(h.sample(11)).toBeNull();
  });

  it('a kill (the death of the enemy hit, in the same batch) holds longer and is marked as a kill', () => {
    const h = new HitConfirm();
    h.track([hitOn(3), { t: 'death', enemy: 3 }]);
    expect(h.sample(5)).toEqual({ kill: true, strength: 1 });
    expect(h.sample(5 + HIT_CONFIRM_SEC + EPS)?.kill).toBe(true);
    expect(h.sample(5 + KILL_CONFIRM_SEC - EPS)).not.toBeNull();
    expect(h.sample(5 + KILL_CONFIRM_SEC + EPS)).toBeNull();
    expect(KILL_CONFIRM_SEC).toBeGreaterThan(HIT_CONFIRM_SEC);
  });

  it('hits on the player never show, with or without a death in the batch', () => {
    const h = new HitConfirm();
    h.track([hitOn('player')]);
    expect(h.sample(1)).toBeNull();
    h.track([hitOn('player'), { t: 'death', enemy: 2 }]);
    expect(h.sample(2)).toBeNull();
  });

  it('the death of another enemy does not turn a hit into a kill', () => {
    const h = new HitConfirm();
    h.track([hitOn(1), { t: 'death', enemy: 2 }]);
    expect(h.sample(0)?.kill).toBe(false);
  });

  it('a new hit restarts the timer (automatic fire keeps it up)', () => {
    const h = new HitConfirm();
    h.track([hitOn(1)]);
    h.sample(0);
    h.track([hitOn(1)]);
    expect(h.sample(HIT_CONFIRM_SEC * 0.9)).toEqual({ kill: false, strength: 1 });
    expect(h.sample(HIT_CONFIRM_SEC * 1.5)).not.toBeNull();
    expect(h.sample(HIT_CONFIRM_SEC * 1.9 + EPS)).toBeNull();
  });

  it('a hit during a kill confirm keeps the kill mark; several ticks between frames keep the kill', () => {
    const h = new HitConfirm();
    h.track([hitOn(1), { t: 'death', enemy: 1 }]);
    h.sample(0);
    h.track([hitOn(2)]);
    expect(h.sample(0.2)?.kill).toBe(true);
    expect(h.sample(KILL_CONFIRM_SEC + EPS)?.kill).toBe(true); // extended by the hit
    expect(h.sample(0.2 + HIT_CONFIRM_SEC + EPS)).toBeNull();
    // Kill in one tick, plain hit in the next, no frame in between.
    const g = new HitConfirm();
    g.track([hitOn(1), { t: 'death', enemy: 1 }]);
    g.track([hitOn(2)]);
    expect(g.sample(0)?.kill).toBe(true);
  });

  it('a hit landing on a fading kill mark re-flashes it: full strength again, still a kill', () => {
    const h = new HitConfirm();
    h.track([hitOn(1), { t: 'death', enemy: 1 }]);
    h.sample(0);
    const fading = h.sample(KILL_CONFIRM_SEC * 0.9);
    expect(fading?.strength).toBeLessThan(0.5);
    h.track([hitOn(2)]);
    expect(h.sample(KILL_CONFIRM_SEC * 0.9)).toEqual({ kill: true, strength: 1 });
    // ...and it then runs for a hit's time from the re-flash.
    expect(h.sample(KILL_CONFIRM_SEC * 0.9 + HIT_CONFIRM_SEC - EPS)).not.toBeNull();
    expect(h.sample(KILL_CONFIRM_SEC * 0.9 + HIT_CONFIRM_SEC + EPS)).toBeNull();
  });

  it('sample reuses one mark object instead of allocating per frame', () => {
    const h = new HitConfirm();
    h.track([hitOn(1)]);
    const a = h.sample(0);
    const b = h.sample(0.01);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
  });
});
